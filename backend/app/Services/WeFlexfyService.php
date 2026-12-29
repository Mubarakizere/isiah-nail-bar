<?php

namespace App\Services;

use App\Exceptions\WeFlexfyApiException;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Http\Client\Response;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;
use RuntimeException;

class WeFlexfyService
{
    private string $accessKey;
    private string $companyAccessKey;
    private string $companySecretKey;
    private string $baseUrl;
    private string $recipientNumber;

    public function __construct()
    {
        $this->accessKey = (string) config('services.weflexfy.access_key', '');
        $this->companyAccessKey = (string) config('services.weflexfy.company_access_key', '');
        $this->companySecretKey = (string) config('services.weflexfy.company_secret_key', '');
        $this->baseUrl = rtrim((string) config('services.weflexfy.base_url', 'https://api.weflexfy.com'), '/');
        $this->recipientNumber = (string) config('services.weflexfy.recipient_number', '');
    }

    public function initiatePayment(array $payload): array
    {
        if ($this->accessKey === '' || $this->recipientNumber === '') {
            throw new RuntimeException('WeFlexy payment configuration is incomplete.');
        }

        try {
            // Leave enough time for Laravel to return a JSON pending response
            // before PHP's worker execution limit is reached.
            $response = Http::connectTimeout(3)
                ->timeout(12)
                ->withHeaders([
                    'access_key' => $this->accessKey,
                    'Accept' => 'application/json',
                    'Content-Type' => 'application/json',
                ])
                ->post($this->baseUrl.'/api/v1/payment/initiate', $payload);
        } catch (ConnectionException $exception) {
            // The provider may have accepted the request before a timeout.
            // Keep its booking pending; never blindly send the charge again.
            Log::warning('WeFlexy payment initiation had no confirmed response.');
            throw $exception;
        }

        if (!$response->successful()) {
            Log::warning('WeFlexy rejected payment initiation.', ['http_status' => $response->status()]);
            if ($response->serverError()) {
                // A gateway 5xx may happen after it created the payment. Keep
                // the local attempt pending until a signed event settles it.
                throw new ConnectionException('WeFlexy payment initiation outcome is uncertain.');
            }
            throw new RuntimeException('WeFlexy could not start this payment.');
        }

        $data = $response->json();
        $providerData = is_array($data) ? ($data['data'] ?? null) : null;
        $iframeUrl = is_array($providerData)
            ? ($providerData['iframeUrl'] ?? $providerData['iframe_url'] ?? null)
            : null;

        if (!is_array($data) || ($data['status'] ?? null) !== 'success' || !is_string($iframeUrl)) {
            Log::warning('WeFlexy returned an incomplete payment initiation response.');
            throw new ConnectionException('WeFlexy returned no usable checkout URL.');
        }

        $url = parse_url($iframeUrl);
        $host = strtolower((string) ($url['host'] ?? ''));
        $isWeFlexyHost = $host === 'weflexfy.com' || str_ends_with($host, '.weflexfy.com');
        if (($url['scheme'] ?? null) !== 'https' || !$isWeFlexyHost) {
            Log::warning('WeFlexy returned a checkout URL outside its documented HTTPS domain.');
            throw new ConnectionException('WeFlexy returned an invalid checkout URL.');
        }

        return $data;
    }

    public function recipientNumber(): string
    {
        return $this->recipientNumber;
    }

    public function hasCompanyAccessKey(): bool
    {
        return $this->companyAccessKey !== '';
    }

    public function hasCompanySecretKey(): bool
    {
        return $this->companySecretKey !== '';
    }

    public function isWithdrawalConfigured(): bool
    {
        return $this->hasCompanyAccessKey() && $this->hasCompanySecretKey();
    }

    /**
     * Fetch the current company wallet balance and fixed disbursement fee.
     *
     * @return array{currency: string, balance: int, disbursementFeeAmount: int}
     */
    public function getWalletBalance(): array
    {
        if (!$this->hasCompanyAccessKey()) {
            throw new WeFlexfyApiException(
                'Company payout service is not configured yet.',
                503
            );
        }

        try {
            $response = Http::connectTimeout(3)
                ->timeout(12)
                ->withHeaders([
                    'access_key' => $this->companyAccessKey,
                    'Accept' => 'application/json',
                ])
                ->get($this->baseUrl.'/api/v1/vendor/wallet/balance');
        } catch (ConnectionException $exception) {
            Log::warning('WeFlexy wallet balance check timed out.');
            throw new WeFlexfyApiException(
                'Could not reach WeFlexy to check wallet balance. Please try again.',
                504,
                uncertain: true,
                previous: $exception
            );
        }

        if (!$response->successful()) {
            $message = $this->extractErrorMessage($response, 'Could not retrieve WeFlexy company wallet balance.');
            Log::warning('WeFlexy wallet balance request failed.', [
                'http_status' => $response->status(),
                'message' => $message,
            ]);
            throw new WeFlexfyApiException(
                $message,
                $response->status(),
                uncertain: $response->serverError()
            );
        }

        $data = $response->json();
        if (!is_array($data) || !isset($data['balance']) || !is_numeric($data['balance'])) {
            throw new WeFlexfyApiException('WeFlexy returned an invalid wallet balance response.', 502);
        }

        $fee = $data['disbursementFeeAmount'] ?? 0;
        if (!is_numeric($fee)) {
            throw new WeFlexfyApiException('WeFlexy returned an invalid disbursement fee.', 502);
        }

        return [
            'currency' => strtoupper((string) ($data['currency'] ?? 'RWF')),
            'balance' => (int) round((float) $data['balance']),
            'disbursementFeeAmount' => (int) round((float) $fee),
        ];
    }

    /**
     * Initiate a company wallet withdrawal to a Rwanda mobile-money or bank account.
     *
     * @param  array{amount: int, destinationProvider: string, phoneNumber: string, requestId: string, expectedFeeAmount: int}  $payload
     * @return array{disbursementId: int|null, disbursementRef: string, status: string}
     */
    public function initiateWithdrawal(array $payload): array
    {
        if (!$this->isWithdrawalConfigured()) {
            throw new WeFlexfyApiException(
                'Company payout service is not configured yet.',
                503
            );
        }

        $requestBody = [
            'amount' => (int) $payload['amount'],
            'destinationProvider' => (string) $payload['destinationProvider'],
            'phoneNumber' => (string) $payload['phoneNumber'],
            'requestId' => (string) $payload['requestId'],
            'expectedFeeAmount' => (int) $payload['expectedFeeAmount'],
        ];

        try {
            $response = Http::connectTimeout(3)
                ->timeout(12)
                ->withHeaders([
                    'access_key' => $this->companyAccessKey,
                    'Accept' => 'application/json',
                    'Content-Type' => 'application/json',
                ])
                ->post($this->baseUrl.'/api/v1/vendor/wallet/withdraw', $requestBody);
        } catch (ConnectionException $exception) {
            Log::warning('WeFlexy withdrawal request timed out; outcome uncertain.', [
                'request_id' => $requestBody['requestId'],
            ]);
            throw new WeFlexfyApiException(
                'WeFlexy did not confirm the withdrawal in time. Retry using the same request ID rather than creating a new payout.',
                504,
                uncertain: true,
                previous: $exception
            );
        }

        if (!$response->successful()) {
            $message = $this->extractErrorMessage($response, 'WeFlexy could not process this withdrawal request.');
            $status = $response->status();
            $uncertain = $status === 503 || $response->serverError();

            Log::warning('WeFlexy withdrawal request did not succeed.', [
                'http_status' => $status,
                'uncertain' => $uncertain,
                'request_id' => $requestBody['requestId'],
                'message' => $message,
            ]);

            throw new WeFlexfyApiException($message, $status, uncertain: $uncertain);
        }

        $data = $response->json();
        $disbursementRef = is_array($data) ? ($data['disbursementRef'] ?? null) : null;
        if (!is_array($data) || !is_string($disbursementRef) || trim($disbursementRef) === '') {
            Log::warning('WeFlexy returned an incomplete withdrawal acceptance response.', [
                'request_id' => $requestBody['requestId'],
            ]);
            throw new WeFlexfyApiException(
                'WeFlexy accepted the request with an incomplete reference. Retry safely with the same request ID.',
                502,
                uncertain: true
            );
        }

        $disbursementId = isset($data['disbursementId']) && is_numeric($data['disbursementId'])
            ? (int) $data['disbursementId']
            : null;
        $status = strtoupper(trim((string) ($data['status'] ?? 'PENDING')));
        if ($status === '') {
            $status = 'PENDING';
        }

        return [
            'disbursementId' => $disbursementId,
            'disbursementRef' => trim($disbursementRef),
            'status' => $status,
        ];
    }

    private function extractErrorMessage(Response $response, string $fallback): string
    {
        $json = $response->json();
        if (is_array($json)) {
            foreach (['message', 'error', 'detail'] as $key) {
                $candidate = $json[$key] ?? null;
                if (is_string($candidate) && trim($candidate) !== '') {
                    $clean = trim($candidate);
                    $clean = preg_replace('/\bWEFLEXFY_[A-Z0-9_]+\b/', '[redacted]', $clean) ?? $clean;
                    $clean = preg_replace('/\b(access[_-]?key|secret[_-]?key|api[_-]?key|authorization|bearer)\s*[:=]\s*\S+/i', '$1: [redacted]', $clean) ?? $clean;
                    $clean = preg_replace('/\bBearer\s+[A-Za-z0-9\-._~+\/=]+/i', 'Bearer [redacted]', $clean) ?? $clean;
                    return mb_substr($clean, 0, 320);
                }
            }
        }

        return $fallback;
    }
}
