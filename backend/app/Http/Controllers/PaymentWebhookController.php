<?php

namespace App\Http\Controllers;

use App\Mail\BookingConfirmed;
use App\Mail\ProviderNewBooking;
use App\Models\Booking;
use App\Models\Payment;
use App\Models\WebhookLog;
use App\Models\Withdrawal;
use Firebase\JWT\ExpiredException;
use Firebase\JWT\JWT;
use Firebase\JWT\Key;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Mail;
use Throwable;

class PaymentWebhookController extends Controller
{
    public function handleWeFlexfyWebhook(Request $request): JsonResponse
    {
        $token = $request->input('token');
        $requestType = strtolower((string) $request->input('requestType', ''));

        if (!is_string($token) || $token === '' || !in_array($requestType, ['payment', 'transfer', 'withdrawal'], true)) {
            $this->logRejectedWebhook('Invalid webhook payload.', $requestType);
            return response()->json(['error' => 'Invalid webhook payload.'], 400);
        }

        $secret = $requestType === 'withdrawal'
            ? (string) config('services.weflexfy.company_secret_key', '')
            : (string) config('services.weflexfy.secret_key', '');

        if ($secret === '') {
            Log::error($requestType === 'withdrawal'
                ? 'WeFlexy company webhook secret is not configured.'
                : 'WeFlexy webhook secret is not configured.');
            $this->logRejectedWebhook('Webhook is not configured.', $requestType);
            return response()->json(['error' => 'Webhook is not configured.'], 503);
        }

        try {
            $verified = JWT::decode($token, new Key($secret, 'HS256'));
            $decoded = json_decode(json_encode($verified, JSON_THROW_ON_ERROR), true, 512, JSON_THROW_ON_ERROR);
        } catch (ExpiredException) {
            $this->logRejectedWebhook('Webhook token expired.', $requestType);
            return response()->json(['error' => 'Webhook token expired.'], 401);
        } catch (Throwable $exception) {
            Log::warning('WeFlexy webhook signature verification failed.');
            $this->logRejectedWebhook('Invalid webhook signature.', $requestType);
            return response()->json(['error' => 'Invalid webhook signature.'], 401);
        }

        if (!is_array($decoded)) {
            $this->logRejectedWebhook('Invalid webhook claims.', $requestType);
            return response()->json(['error' => 'Invalid webhook payload.'], 400);
        }

        $safePayload = $this->safePayload($requestType, $decoded);
        WebhookLog::create([
            'type' => 'weflexfy_'.$requestType,
            'payload' => $safePayload,
            'status' => $decoded['status'] ?? null,
        ]);

        if ($requestType === 'withdrawal') {
            if (isset($decoded['paymentRef'])
                || isset($decoded['transferRef'])
                || !is_string($decoded['disbursementRef'] ?? null)
                || $decoded['disbursementRef'] === ''
                || !is_string($decoded['status'] ?? null)
                || !in_array($decoded['status'], ['SUCCESS', 'FAILED'], true)) {
                return response()->json(['error' => 'Webhook payload does not describe a withdrawal event.'], 400);
            }

            return $this->processWithdrawalEvent($decoded, $safePayload);
        }

        if ($requestType === 'transfer') {
            if (empty($decoded['transferRef']) || isset($decoded['paymentMethod']) || isset($decoded['disbursementRef'])) {
                return response()->json(['error' => 'Webhook payload does not describe a transfer event.'], 400);
            }
            // A transfer callback can recover identifiers when the synchronous
            // initiation response timed out. It never settles customer payment.
            return $this->correlateTransferEvent($decoded);
        }

        // requestType is outside the JWT. Check the signed payload shape too,
        // so a signed transfer or withdrawal event cannot be replayed as a payment event.
        if (isset($decoded['transferRef'])
            || isset($decoded['disbursementRef'])
            || empty($decoded['paymentRef'])
            || empty($decoded['requestToken'])
            || empty($decoded['status'])) {
            return response()->json(['error' => 'Webhook payload does not describe a payment event.'], 400);
        }

        return $this->processPaymentEvent($decoded, $safePayload);
    }

    private function correlateTransferEvent(array $payload): JsonResponse
    {
        $transferPayload = $payload['payload'] ?? null;
        $paymentId = is_array($transferPayload)
            ? filter_var($transferPayload['payment_id'] ?? null, FILTER_VALIDATE_INT)
            : false;
        $requestToken = $payload['requestToken'] ?? null;
        $paymentRef = $payload['paymentRef'] ?? null;

        // Some transfer configurations omit the custom payload. Keep those
        // callbacks as audit records, but don't guess which payment they belong to.
        if (!$paymentId || !is_string($requestToken) || $requestToken === ''
            || !is_string($paymentRef) || $paymentRef === '') {
            return response()->json(['message' => 'Transfer event recorded.']);
        }

        $correlation = DB::transaction(function () use ($paymentId, $requestToken, $paymentRef, $transferPayload): string {
            $payment = Payment::query()->whereKey($paymentId)->lockForUpdate()->first();
            if (!$payment) {
                return 'not_found';
            }

            $booking = Booking::query()->whereKey($payment->booking_id)->lockForUpdate()->first();
            if (!$booking) {
                return 'mismatch';
            }

            $payloadBookingId = filter_var($transferPayload['booking_id'] ?? null, FILTER_VALIDATE_INT);
            $payloadReference = $transferPayload['reference'] ?? null;
            if (($payloadBookingId && (int) $payloadBookingId !== (int) $booking->id)
                || (is_string($payloadReference) && $payloadReference !== '' && $payloadReference !== $booking->reference)) {
                return 'mismatch';
            }

            if (($payment->request_token && $payment->request_token !== $requestToken)
                || ($payment->payment_ref && $payment->payment_ref !== $paymentRef)) {
                return 'mismatch';
            }

            $identifierCollision = Payment::query()
                ->where('id', '!=', $payment->id)
                ->where(function ($query) use ($requestToken, $paymentRef) {
                    $query->where('request_token', $requestToken)->orWhere('payment_ref', $paymentRef);
                })
                ->exists();
            if ($identifierCollision) {
                return 'mismatch';
            }

            $payment->request_token = $requestToken;
            $payment->payment_ref = $paymentRef;
            $payment->save();

            return 'correlated';
        }, 3);

        if ($correlation === 'mismatch') {
            Log::warning('WeFlexy transfer identifiers did not match the local checkout.', ['payment_id' => $paymentId]);
            return response()->json(['error' => 'Transfer correlation mismatch.'], 409);
        }
        if ($correlation === 'not_found') {
            Log::notice('WeFlexy transfer event has no matching local payment.', ['payment_id' => $paymentId]);
            return response()->json(['message' => 'Transfer event recorded; no local payment matched.']);
        }

        return response()->json(['message' => 'Transfer event recorded and checkout identifiers correlated.']);
    }

    private function processPaymentEvent(array $payload, array $safePayload): JsonResponse
    {
        $requestToken = $payload['requestToken'] ?? null;
        $paymentRef = $payload['paymentRef'] ?? null;
        $status = strtoupper((string) ($payload['status'] ?? ''));

        if (!is_string($requestToken) || $requestToken === '' || !is_string($paymentRef) || $paymentRef === '') {
            return response()->json(['error' => 'Payment correlation fields are missing.'], 400);
        }

        if (!isset($payload['amount']) || !is_numeric($payload['amount'])) {
            return response()->json(['error' => 'Payment amount is missing or invalid.'], 422);
        }

        $tokenMatches = Payment::query()->where('request_token', $requestToken)->limit(2)->get();
        $referenceMatches = Payment::query()->where('payment_ref', $paymentRef)->limit(2)->get();
        if ($tokenMatches->count() > 1 || $referenceMatches->count() > 1) {
            Log::error('WeFlexy payment identifiers are ambiguous.');
            return response()->json(['error' => 'Payment correlation is ambiguous.'], 409);
        }

        $byToken = $tokenMatches->first();
        $byReference = $referenceMatches->first();
        if ($byToken && $byReference && $byToken->id !== $byReference->id) {
            Log::warning('WeFlexy payment identifiers point to different local payments.');
            return response()->json(['error' => 'Payment correlation mismatch.'], 409);
        }

        $payment = $byToken ?? $byReference;
        if (!$payment) {
            Log::notice('WeFlexy payment event has no matching local payment.');
            return response()->json(['error' => 'Payment not found.'], 404);
        }

        if (isset($payload['amount']) && abs((float) $payload['amount'] - (float) $payment->amount) > 0.01) {
            Log::warning('WeFlexy payment amount did not match the pending payment.', ['payment_id' => $payment->id]);
            return response()->json(['error' => 'Payment amount mismatch.'], 422);
        }
        if (isset($payload['currency']) && strtoupper((string) $payload['currency']) !== 'RWF') {
            return response()->json(['error' => 'Payment currency mismatch.'], 422);
        }

        if (!in_array($status, ['SUCCESS', 'FAILED', 'DECLINED', 'CANCELLED', 'PENDING'], true)) {
            return response()->json(['error' => 'Unsupported payment status.'], 422);
        }
        if ($status === 'PENDING') {
            return response()->json(['message' => 'Payment is still pending.']);
        }

        $shouldNotify = false;
        $booking = DB::transaction(function () use ($payment, $paymentRef, $requestToken, $status, $payload, $safePayload, &$shouldNotify) {
            $lockedPayment = Payment::query()->whereKey($payment->id)->lockForUpdate()->firstOrFail();
            $booking = Booking::query()->whereKey($lockedPayment->booking_id)->lockForUpdate()->firstOrFail();

            if (($lockedPayment->request_token && $lockedPayment->request_token !== $requestToken)
                || ($lockedPayment->payment_ref && $lockedPayment->payment_ref !== $paymentRef)) {
                abort(409, 'Payment identifiers do not match the saved checkout.');
            }

            $identifierCollision = Payment::query()
                ->where('id', '!=', $lockedPayment->id)
                ->where(function ($query) use ($requestToken, $paymentRef) {
                    $query->where('request_token', $requestToken)->orWhere('payment_ref', $paymentRef);
                })
                ->exists();
            if ($identifierCollision) {
                abort(409, 'Payment identifiers are already linked to another checkout.');
            }

            // Repeated or delayed failure events can never undo a successful payment.
            if ($lockedPayment->status === 'paid') {
                return $booking->load(['customer', 'provider', 'services']);
            }

            if ($paymentRef) {
                $lockedPayment->payment_ref = $paymentRef;
            }
            if ($requestToken) {
                $lockedPayment->request_token = $requestToken;
            }
            $lockedPayment->webhook_payload = $safePayload;

            if ($status === 'SUCCESS') {
                $lockedPayment->status = 'paid';
                $lockedPayment->paid_at = $lockedPayment->paid_at ?? now();
                $lockedPayment->actual_method_used = $this->paymentMethod($payload);
                $lockedPayment->provider_transaction_id = $payload['transactionId'] ?? $payload['id'] ?? $lockedPayment->provider_transaction_id;
                $lockedPayment->save();

                $paidTotal = (float) Payment::query()->where('booking_id', $booking->id)->where('status', 'paid')->sum('amount');
                $bookingTotal = (float) $booking->services->sum(fn ($service) => (float) ($service->pivot?->price_at_booking ?? $service->price)) * ($booking->is_home_service ? 2 : 1)
                    + (float) $booking->pickup_fee;
                $booking->status = 'accepted';
                $booking->is_fully_paid = $bookingTotal > 0 && $paidTotal >= $bookingTotal;
                $booking->save();
                $shouldNotify = true;
            } else {
                $lockedPayment->status = 'failed';
                $lockedPayment->paid_at = null;
                $lockedPayment->save();

                $hasSuccessfulPayment = Payment::query()
                    ->where('booking_id', $booking->id)
                    ->where('status', 'paid')
                    ->exists();
                $latestPaymentId = Payment::query()->where('booking_id', $booking->id)->max('id');
                if (!$hasSuccessfulPayment && (int) $latestPaymentId === (int) $lockedPayment->id) {
                    $booking->status = 'declined';
                    $booking->save();
                }
            }

            return $booking->load(['customer', 'provider', 'services']);
        }, 3);

        if ($shouldNotify) {
            $this->sendNotifications($booking);
        }

        return response()->json(['message' => 'Payment event processed.']);
    }

    private function processWithdrawalEvent(array $payload, array $safePayload): JsonResponse
    {
        $disbursementRef = $payload['disbursementRef'];
        $status = $payload['status'];

        $outcome = $this->saveWithdrawalOutcomeOnce($disbursementRef, $status, $safePayload);

        if ($outcome === 'not_found') {
            Log::notice('WeFlexy withdrawal event has no matching local withdrawal.', [
                'disbursement_ref' => $disbursementRef,
            ]);
            return response()->json(['error' => 'Withdrawal not found.'], 404);
        }

        return response()->json(['message' => 'Withdrawal event processed.']);
    }

    private function saveWithdrawalOutcomeOnce(string $disbursementRef, string $webhookStatus, array $safePayload): string
    {
        return DB::transaction(function () use ($disbursementRef, $webhookStatus, $safePayload): string {
            $withdrawal = Withdrawal::query()
                ->where('disbursement_ref', $disbursementRef)
                ->lockForUpdate()
                ->first();

            if (!$withdrawal) {
                return 'not_found';
            }

            if ($withdrawal->isSettled()) {
                return 'already_settled';
            }

            $withdrawal->status = $webhookStatus === 'SUCCESS'
                ? Withdrawal::STATUS_COMPLETED
                : Withdrawal::STATUS_FAILED;
            $withdrawal->webhook_payload = $safePayload;
            $withdrawal->settled_at = $withdrawal->settled_at ?? now();
            $withdrawal->last_error = $webhookStatus === 'FAILED'
                ? ($withdrawal->last_error ?: 'Confirmed failure from WeFlexy; amount and fee refunded to company wallet.')
                : null;
            $withdrawal->save();

            return 'updated';
        }, 3);
    }

    private function safePayload(string $type, array $payload): array
    {
        $keys = match ($type) {
            'payment' => ['paymentRef', 'requestToken', 'status', 'amount', 'currency', 'paymentMethod', 'paymentChannel', 'transactionId', 'id'],
            'withdrawal' => ['disbursementRef', 'status', 'iat', 'exp'],
            default => ['transferRef', 'paymentRef', 'requestToken', 'status', 'amount', 'payload'],
        };

        $safe = [];
        foreach ($keys as $key) {
            if (array_key_exists($key, $payload)) {
                $safe[$key] = $payload[$key];
            }
        }

        if ($type === 'transfer' && is_array($safe['payload'] ?? null)) {
            $safe['payload'] = array_intersect_key($safe['payload'], array_flip(['booking_id', 'reference', 'payment_id', 'type']));
        }

        return $safe;
    }

    private function paymentMethod(array $payload): ?string
    {
        $method = strtoupper(trim((string) ($payload['paymentMethod'] ?? $payload['paymentChannel'] ?? '')));
        if ($method === '') {
            return null;
        }

        if (str_contains($method, 'MTN') || in_array($method, ['MOMO', 'MOBILE_MONEY'], true)) {
            return 'momo';
        }

        if (str_contains($method, 'AIRTEL')) {
            return 'airtel';
        }

        if (in_array($method, ['CARD', 'VISA', 'MASTERCARD'], true) || str_contains($method, 'CARD')) {
            return 'card';
        }

        return null;
    }

    private function logRejectedWebhook(string $reason, string $requestType = ''): void
    {
        try {
            WebhookLog::create([
                'type' => 'weflexfy_rejected',
                'payload' => [
                    'request_type' => $requestType !== '' ? $requestType : null,
                    'reason' => $reason,
                ],
                'status' => 'rejected',
            ]);
        } catch (Throwable $exception) {
            Log::warning('Failed to persist rejected WeFlexy webhook log.', [
                'reason' => $reason,
                'error' => $exception->getMessage(),
            ]);
        }
    }

    private function sendNotifications(Booking $booking): void
    {
        $customer = $booking->customer;
        $user = $customer?->user;
        $email = $user?->email ?? $customer?->email;
        $customerPhone = $customer?->phone ?? $user?->phone;
        $reawap = app(\App\Services\ReawapService::class);

        try {
            if ($email) {
                Mail::to($email)->send(new BookingConfirmed($booking));
            }
        } catch (Throwable $exception) {
            Log::warning('Booking confirmation email could not be sent.', ['booking_id' => $booking->id]);
        }

        try {
            if ($customerPhone) {
                $reawap->sendText(
                    $customerPhone,
                    \App\Support\WhatsAppMessages::bookingConfirmedCustomer($booking),
                    "booking-confirmed-{$booking->id}-customer"
                );
            }
        } catch (Throwable $exception) {
            Log::warning('Booking confirmation WhatsApp could not be sent.', ['booking_id' => $booking->id]);
        }

        try {
            if ($booking->provider) {
                foreach ($booking->provider->getNotificationEmails() as $providerEmail) {
                    Mail::to($providerEmail)->send(new ProviderNewBooking($booking));
                }
            }
        } catch (Throwable $exception) {
            Log::warning('Provider booking email could not be sent.', ['booking_id' => $booking->id]);
        }

        try {
            $providerPhone = $booking->provider?->phone;
            if ($providerPhone) {
                $reawap->sendText(
                    $providerPhone,
                    \App\Support\WhatsAppMessages::bookingConfirmedProvider($booking),
                    "booking-confirmed-{$booking->id}-provider"
                );
            }
        } catch (Throwable $exception) {
            Log::warning('Provider booking WhatsApp could not be sent.', ['booking_id' => $booking->id]);
        }
    }
}
