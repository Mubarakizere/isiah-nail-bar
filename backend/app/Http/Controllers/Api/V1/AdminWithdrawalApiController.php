<?php

namespace App\Http\Controllers\Api\V1;

use App\Exceptions\WeFlexfyApiException;
use App\Http\Controllers\Controller;
use App\Models\Withdrawal;
use App\Services\WeFlexfyService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;

class AdminWithdrawalApiController extends Controller
{
    public function balance(WeFlexfyService $weFlexfy): JsonResponse
    {
        $configured = $weFlexfy->isWithdrawalConfigured();

        if (!$configured) {
            return response()->json([
                'success' => true,
                'configured' => false,
                'data' => null,
                'message' => 'Payout service is not active yet. Please contact your system administrator to complete setup.',
            ]);
        }

        try {
            $balance = $weFlexfy->getWalletBalance();

            return response()->json([
                'success' => true,
                'configured' => true,
                'data' => $balance,
            ]);
        } catch (WeFlexfyApiException $exception) {
            return response()->json([
                'success' => false,
                'configured' => true,
                'message' => $this->sanitizeMessage($exception->getMessage()) ?? 'Could not retrieve wallet balance.',
            ], $exception->httpStatus());
        }
    }

    public function index(Request $request, WeFlexfyService $weFlexfy): JsonResponse
    {
        $filters = $request->validate([
            'page' => ['nullable', 'integer', 'min:1'],
            'status' => ['nullable', 'string', 'max:40'],
        ]);

        $query = Withdrawal::query()->with('user:id,name,email')->latest();
        if (!empty($filters['status']) && strtoupper($filters['status']) !== 'ALL') {
            $query->where('status', strtoupper($filters['status']));
        }

        $withdrawals = $query->paginate(15);

        $statusCounts = Withdrawal::query()
            ->selectRaw('UPPER(status) as normalized_status, COUNT(*) as aggregate')
            ->groupBy('normalized_status')
            ->pluck('aggregate', 'normalized_status');

        $totalDisbursed = (int) Withdrawal::query()
            ->where('status', Withdrawal::STATUS_COMPLETED)
            ->sum('amount');

        $reservedAmount = (int) Withdrawal::query()
            ->whereIn('status', [
                Withdrawal::STATUS_PENDING,
                Withdrawal::STATUS_WAITING_FOR_SETTLEMENT,
            ])
            ->sum('total_deducted');

        return response()->json([
            'success' => true,
            'configured' => $weFlexfy->isWithdrawalConfigured(),
            'providers' => $this->providerCatalog(),
            'limits' => [
                'min_amount' => Withdrawal::MIN_AMOUNT,
                'max_amount' => Withdrawal::MAX_AMOUNT,
                'currency' => 'RWF',
            ],
            'data' => $withdrawals->getCollection()
                ->map(fn (Withdrawal $withdrawal) => $this->serializeWithdrawal($withdrawal))
                ->values(),
            'meta' => [
                'current_page' => $withdrawals->currentPage(),
                'last_page' => $withdrawals->lastPage(),
                'per_page' => $withdrawals->perPage(),
                'total' => $withdrawals->total(),
            ],
            'stats' => [
                'total' => (int) $statusCounts->sum(),
                'completed' => (int) ($statusCounts[Withdrawal::STATUS_COMPLETED] ?? 0),
                'pending' => (int) (
                    ($statusCounts[Withdrawal::STATUS_INITIATED] ?? 0)
                    + ($statusCounts[Withdrawal::STATUS_PENDING] ?? 0)
                    + ($statusCounts[Withdrawal::STATUS_WAITING_FOR_SETTLEMENT] ?? 0)
                ),
                'uncertain' => (int) ($statusCounts[Withdrawal::STATUS_UNCERTAIN] ?? 0),
                'failed' => (int) (
                    ($statusCounts[Withdrawal::STATUS_FAILED] ?? 0)
                    + ($statusCounts[Withdrawal::STATUS_REJECTED] ?? 0)
                ),
                'total_disbursed' => $totalDisbursed,
                'reserved_amount' => $reservedAmount,
            ],
        ]);
    }

    public function store(Request $request, WeFlexfyService $weFlexfy): JsonResponse
    {
        if (!$weFlexfy->isWithdrawalConfigured()) {
            return response()->json([
                'success' => false,
                'configured' => false,
                'message' => 'Payout service is not active yet. Please contact your system administrator to complete setup.',
            ], 503);
        }

        $validated = $request->validate([
            'destination_provider' => ['required', 'string', Rule::in(Withdrawal::PROVIDERS)],
            'recipient_account' => ['required', 'string', 'max:64'],
            'amount' => ['required', 'integer', 'min:'.Withdrawal::MIN_AMOUNT, 'max:'.Withdrawal::MAX_AMOUNT],
            'expected_fee_amount' => ['required', 'integer', 'min:0'],
            'request_id' => ['nullable', 'uuid'],
            'notes' => ['nullable', 'string', 'max:500'],
        ]);

        $provider = $validated['destination_provider'];
        $account = $this->normalizeAndValidateAccount($provider, $validated['recipient_account']);
        $amount = (int) $validated['amount'];
        $feeAmount = (int) $validated['expected_fee_amount'];
        $requestId = $validated['request_id'] ?? (string) Str::uuid();
        $notes = isset($validated['notes']) && trim($validated['notes']) !== ''
            ? trim($validated['notes'])
            : null;

        $outcome = DB::transaction(function () use (
            $request,
            $requestId,
            $provider,
            $account,
            $amount,
            $feeAmount,
            $notes
        ): array {
            $existing = Withdrawal::query()
                ->where('request_id', $requestId)
                ->lockForUpdate()
                ->first();

            if ($existing) {
                $sameDetails = $existing->destination_provider === $provider
                    && $existing->recipient_account === $account
                    && (int) $existing->amount === $amount
                    && (int) $existing->fee_amount === $feeAmount;

                if (!$sameDetails) {
                    return ['status' => 'conflict', 'withdrawal' => $existing];
                }

                if ($existing->canRetry()) {
                    $existing->status = Withdrawal::STATUS_INITIATED;
                    $existing->retry_count = $existing->retry_count + 1;
                    $existing->last_attempted_at = now();
                    $existing->save();
                    return ['status' => 'send', 'withdrawal' => $existing];
                }

                return ['status' => 'existing', 'withdrawal' => $existing];
            }

            $withdrawal = Withdrawal::create([
                'user_id' => $request->user()?->id,
                'request_id' => $requestId,
                'destination_provider' => $provider,
                'recipient_account' => $account,
                'amount' => $amount,
                'fee_amount' => $feeAmount,
                'total_deducted' => $amount + $feeAmount,
                'currency' => 'RWF',
                'status' => Withdrawal::STATUS_INITIATED,
                'notes' => $notes,
                'last_attempted_at' => now(),
            ]);

            return ['status' => 'send', 'withdrawal' => $withdrawal];
        }, 3);

        /** @var Withdrawal $withdrawal */
        $withdrawal = $outcome['withdrawal'];

        if ($outcome['status'] === 'conflict') {
            return response()->json([
                'success' => false,
                'message' => 'This request ID is already associated with different withdrawal details.',
            ], 409);
        }

        if ($outcome['status'] === 'existing') {
            return response()->json([
                'success' => $withdrawal->status !== Withdrawal::STATUS_REJECTED,
                'idempotent_replay' => true,
                'data' => $this->serializeWithdrawal($withdrawal->load('user:id,name,email')),
                'message' => $withdrawal->last_error ?: 'Withdrawal already recorded for this request ID.',
            ], $withdrawal->status === Withdrawal::STATUS_REJECTED ? 400 : 200);
        }

        return $this->dispatchToWeFlexfy($withdrawal, $weFlexfy, 201);
    }

    public function retry(Request $request, Withdrawal $withdrawal, WeFlexfyService $weFlexfy): JsonResponse
    {
        if (!$weFlexfy->isWithdrawalConfigured()) {
            return response()->json([
                'success' => false,
                'configured' => false,
                'message' => 'Payout service is not active yet. Please contact your system administrator to complete setup.',
            ], 503);
        }

        $claimed = Withdrawal::query()
            ->whereKey($withdrawal->id)
            ->where('status', Withdrawal::STATUS_UNCERTAIN)
            ->update([
                'status' => Withdrawal::STATUS_INITIATED,
                'retry_count' => DB::raw('retry_count + 1'),
                'last_attempted_at' => now(),
                'updated_at' => now(),
            ]);

        if ($claimed === 0) {
            $fresh = $withdrawal->fresh('user:id,name,email');
            return response()->json([
                'success' => false,
                'message' => 'Only uncertain withdrawals can be retried with the same request ID.',
                'data' => $fresh ? $this->serializeWithdrawal($fresh) : null,
            ], 409);
        }

        $withdrawal->refresh();

        return $this->dispatchToWeFlexfy($withdrawal, $weFlexfy, 200);
    }

    private function dispatchToWeFlexfy(Withdrawal $withdrawal, WeFlexfyService $weFlexfy, int $successStatus): JsonResponse
    {
        try {
            $accepted = $weFlexfy->initiateWithdrawal([
                'amount' => $withdrawal->amount,
                'destinationProvider' => $withdrawal->destination_provider,
                'phoneNumber' => $withdrawal->recipient_account,
                'requestId' => $withdrawal->request_id,
                'expectedFeeAmount' => $withdrawal->fee_amount,
            ]);

            $withdrawal->disbursement_id = $accepted['disbursementId'];
            $withdrawal->disbursement_ref = $accepted['disbursementRef'];
            $withdrawal->status = $accepted['status'];
            $withdrawal->last_error = null;
            $withdrawal->save();

            return response()->json([
                'success' => true,
                'uncertain' => false,
                'message' => 'Withdrawal queued with WeFlexy. Final settlement will arrive via webhook.',
                'data' => $this->serializeWithdrawal($withdrawal->load('user:id,name,email')),
            ], $successStatus);
        } catch (WeFlexfyApiException $exception) {
            if ($exception->isUncertain()) {
                $withdrawal->status = Withdrawal::STATUS_UNCERTAIN;
                $withdrawal->last_error = $exception->getMessage();
                $withdrawal->save();

                return response()->json([
                    'success' => false,
                    'uncertain' => true,
                    'message' => $exception->getMessage(),
                    'data' => $this->serializeWithdrawal($withdrawal->load('user:id,name,email')),
                ], 202);
            }

            $withdrawal->status = Withdrawal::STATUS_REJECTED;
            $withdrawal->last_error = $exception->getMessage();
            $withdrawal->save();

            $httpStatus = in_array($exception->httpStatus(), [400, 401, 403, 404, 422], true)
                ? $exception->httpStatus()
                : 400;

            return response()->json([
                'success' => false,
                'uncertain' => false,
                'message' => $exception->getMessage(),
                'data' => $this->serializeWithdrawal($withdrawal->load('user:id,name,email')),
            ], $httpStatus);
        }
    }

    private function normalizeAndValidateAccount(string $provider, string $rawAccount): string
    {
        if (in_array($provider, Withdrawal::MOBILE_PROVIDERS, true)) {
            $cleaned = preg_replace('/\s+/', '', trim($rawAccount)) ?? '';
            $pattern = $provider === 'MTN'
                ? '/^(?:\+?250|0)7[89]\d{7}$/'
                : '/^(?:\+?250|0)7[23]\d{7}$/';

            if (!preg_match($pattern, $cleaned)) {
                $prefixHint = $provider === 'MTN' ? '078 or 079' : '072 or 073';
                throw ValidationException::withMessages([
                    'recipient_account' => "{$provider} numbers must use {$prefixHint} (local, 250, or +250 format without spaces).",
                ]);
            }

            return $cleaned;
        }

        $trimmed = trim($rawAccount);
        if (!preg_match('/^[A-Za-z0-9._+-]{1,40}$/', $trimmed)) {
            throw ValidationException::withMessages([
                'recipient_account' => 'Bank account numbers allow 1–40 letters, digits, hyphens, underscores, dots, or plus signs (no spaces).',
            ]);
        }

        return $trimmed;
    }

    private function providerCatalog(): array
    {
        $labels = [
            'MTN' => ['label' => 'MTN Mobile Money', 'hint' => '078 / 079 phone number'],
            'AIRTEL' => ['label' => 'Airtel Money', 'hint' => '072 / 073 phone number'],
            'BK' => ['label' => 'Bank of Kigali (BK)', 'hint' => 'Bank account number (keep leading zeros)'],
            'EQUITY' => ['label' => 'Equity Bank Rwanda', 'hint' => 'Bank account number (keep leading zeros)'],
            'GTBANK' => ['label' => 'GTBank Rwanda', 'hint' => 'Bank account number (keep leading zeros)'],
            'I&M' => ['label' => 'I&M Bank Rwanda', 'hint' => 'Bank account number (keep leading zeros)'],
            'BOA' => ['label' => 'Bank of Africa (BOA)', 'hint' => 'Bank account number (keep leading zeros)'],
            'BPR' => ['label' => 'BPR Bank Rwanda', 'hint' => 'Bank account number (keep leading zeros)'],
            'ECOBANK' => ['label' => 'Ecobank Rwanda', 'hint' => 'Bank account number (keep leading zeros)'],
            'ACCESS' => ['label' => 'Access Bank Rwanda', 'hint' => 'Bank account number (keep leading zeros)'],
            'COGEBANQUE' => ['label' => 'Cogebanque', 'hint' => 'Bank account number (keep leading zeros)'],
            'BRD' => ['label' => 'Development Bank of Rwanda (BRD)', 'hint' => 'Bank account number (keep leading zeros)'],
            'AB BANK' => ['label' => 'AB Bank Rwanda', 'hint' => 'Bank account number (keep leading zeros)'],
            'UNGUKA' => ['label' => 'Unguka Bank', 'hint' => 'Bank account number (keep leading zeros)'],
        ];

        return collect(Withdrawal::PROVIDERS)->map(fn (string $code) => [
            'code' => $code,
            'label' => $labels[$code]['label'] ?? $code,
            'kind' => in_array($code, Withdrawal::MOBILE_PROVIDERS, true) ? 'mobile' : 'bank',
            'hint' => $labels[$code]['hint'] ?? 'Recipient account',
        ])->values()->all();
    }

    private function sanitizeMessage(?string $message): ?string
    {
        if ($message === null) {
            return null;
        }

        $clean = trim($message);
        if ($clean === '') {
            return null;
        }

        // Redact internal env variable names or credential-like tokens before sending to clients.
        $clean = preg_replace('/\bWEFLEXFY_[A-Z0-9_]+\b/', '[redacted]', $clean) ?? $clean;
        $clean = preg_replace('/\b(access[_-]?key|secret[_-]?key|api[_-]?key|authorization|bearer)\s*[:=]\s*\S+/i', '$1: [redacted]', $clean) ?? $clean;

        return mb_substr($clean, 0, 320);
    }

    private function serializeWithdrawal(Withdrawal $withdrawal): array
    {
        return [
            'id' => $withdrawal->id,
            'request_id' => $withdrawal->request_id,
            'disbursement_id' => $withdrawal->disbursement_id,
            'disbursement_ref' => $withdrawal->disbursement_ref,
            'destination_provider' => $withdrawal->destination_provider,
            'recipient_account' => $withdrawal->recipient_account,
            'amount' => (int) $withdrawal->amount,
            'fee_amount' => (int) $withdrawal->fee_amount,
            'total_deducted' => (int) $withdrawal->total_deducted,
            'currency' => $withdrawal->currency,
            'status' => $withdrawal->status,
            'notes' => $withdrawal->notes,
            'last_error' => $this->sanitizeMessage($withdrawal->last_error),
            'retry_count' => (int) $withdrawal->retry_count,
            'can_retry' => $withdrawal->canRetry(),
            'initiated_by' => $withdrawal->user ? [
                'id' => $withdrawal->user->id,
                'name' => $withdrawal->user->name,
                'email' => $withdrawal->user->email,
            ] : null,
            'last_attempted_at' => $withdrawal->last_attempted_at?->toISOString(),
            'settled_at' => $withdrawal->settled_at?->toISOString(),
            'created_at' => $withdrawal->created_at?->toISOString(),
            'created_ago' => $withdrawal->created_at?->diffForHumans(),
        ];
    }
}
