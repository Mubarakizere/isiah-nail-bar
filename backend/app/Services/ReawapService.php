<?php

namespace App\Services;

use Illuminate\Http\Client\ConnectionException;
use Illuminate\Http\Client\Response;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;
use RuntimeException;

class ReawapService
{
    private bool $enabled;
    private string $apiKey;
    private string $baseUrl;
    private string $defaultCountry;
    private string $webhookSecret;

    public function __construct()
    {
        $this->enabled = (bool) config('services.reawap.enabled', true);
        $this->apiKey = trim((string) config('services.reawap.api_key', ''));
        $this->baseUrl = rtrim((string) config('services.reawap.base_url', 'https://reawap.com/api/v1'), '/');
        $this->defaultCountry = strtoupper(trim((string) config('services.reawap.default_country', 'RW')));
        $this->webhookSecret = trim((string) config('services.reawap.webhook_secret', ''));
    }

    public function isConfigured(): bool
    {
        return $this->enabled && $this->apiKey !== '';
    }

    /**
     * Queue a WhatsApp text message via Reawap.
     *
     * @return array{sent: bool, retryable: bool, status?: string, id?: string, code?: string, message?: string, request_id?: string|null}
     */
    public function sendText(
        string $phone,
        string $text,
        ?string $idempotencyKey = null,
        ?string $country = null,
        ?string $replyTo = null,
        bool $throwOnRetryable = false
    ): array {
        $payload = $this->buildRecipientPayload($phone, $country);
        $payload['text'] = mb_substr($text, 0, 4096);

        if ($replyTo !== null && $replyTo !== '') {
            $payload['replyTo'] = $replyTo;
        }

        return $this->postMessage($payload, $idempotencyKey, $throwOnRetryable);
    }

    /**
     * Queue a WhatsApp document/media message via Reawap (requires a public https URL).
     *
     * @return array{sent: bool, retryable: bool, status?: string, id?: string, code?: string, message?: string, request_id?: string|null}
     */
    public function sendDocument(
        string $phone,
        string $mediaUrl,
        string $fileName,
        ?string $caption = null,
        ?string $idempotencyKey = null,
        ?string $country = null,
        bool $throwOnRetryable = false
    ): array {
        $payload = $this->buildRecipientPayload($phone, $country);
        $payload['type'] = 'document';
        $payload['mediaUrl'] = $mediaUrl;
        $payload['fileName'] = $fileName;

        if ($caption !== null && $caption !== '') {
            $payload['text'] = mb_substr($caption, 0, 4096);
        }

        return $this->postMessage($payload, $idempotencyKey, $throwOnRetryable);
    }

    /**
     * Check whether a phone number is registered on WhatsApp.
     */
    public function checkNumber(string $phone, ?string $country = null): array
    {
        if (!$this->isConfigured()) {
            return ['ok' => false, 'code' => 'not_configured'];
        }

        $cleanPhone = $this->sanitizePhone($phone);
        $payload = ['phone' => $cleanPhone];
        if (!str_starts_with($cleanPhone, '+')) {
            $payload['country'] = strtoupper($country ?: $this->defaultCountry);
        }

        $response = $this->client()->post($this->baseUrl.'/contacts/check', $payload);

        return $response->json() ?? ['ok' => false, 'status' => $response->status()];
    }

    /**
     * Health check for the linked WhatsApp number.
     */
    public function getNumberStatus(): array
    {
        if (!$this->isConfigured()) {
            return ['status' => 'not_configured'];
        }

        $response = $this->client()->get($this->baseUrl.'/number');

        return $response->json() ?? ['status' => 'unknown', 'http_status' => $response->status()];
    }

    /**
     * Verify Reawap-Signature header: "t=<unix_ts>,v1=<hmac_sha256_hex>".
     */
    public function verifyWebhookSignature(string $rawBody, ?string $signatureHeader, int $toleranceSeconds = 300): bool
    {
        if ($this->webhookSecret === '' || !$signatureHeader) {
            return false;
        }

        $parts = [];
        foreach (explode(',', $signatureHeader) as $segment) {
            $kv = explode('=', trim($segment), 2);
            if (count($kv) === 2) {
                $parts[$kv[0]] = $kv[1];
            }
        }

        $timestamp = $parts['t'] ?? null;
        $signature = $parts['v1'] ?? null;

        if (!$timestamp || !$signature || !ctype_digit((string) $timestamp)) {
            return false;
        }

        if (abs(time() - (int) $timestamp) > $toleranceSeconds) {
            return false;
        }

        $expected = hash_hmac('sha256', "{$timestamp}.{$rawBody}", $this->webhookSecret);

        return hash_equals($expected, $signature);
    }

    private function postMessage(array $payload, ?string $idempotencyKey, bool $throwOnRetryable): array
    {
        if (!$this->isConfigured()) {
            Log::debug('Reawap WhatsApp skipped: service is disabled or REAWAP_API_KEY is missing.');
            return [
                'sent' => false,
                'retryable' => false,
                'code' => 'not_configured',
                'message' => 'Reawap is not configured.',
            ];
        }

        if (empty($payload['to'])) {
            return [
                'sent' => false,
                'retryable' => false,
                'code' => 'missing_phone',
                'message' => 'Recipient phone number is empty.',
            ];
        }

        $headers = [];
        if ($idempotencyKey !== null && $idempotencyKey !== '') {
            $headers['Idempotency-Key'] = $this->sanitizeIdempotencyKey($idempotencyKey);
        }

        try {
            $response = $this->client($headers)->post($this->baseUrl.'/messages', $payload);
        } catch (ConnectionException $exception) {
            Log::warning('Reawap connection failed.', [
                'error' => $exception->getMessage(),
            ]);

            if ($throwOnRetryable) {
                throw new RuntimeException('Reawap connection failed: '.$exception->getMessage(), 0, $exception);
            }

            return [
                'sent' => false,
                'retryable' => true,
                'code' => 'connection_error',
                'message' => $exception->getMessage(),
            ];
        }

        return $this->handleMessageResponse($response, $throwOnRetryable);
    }

    private function handleMessageResponse(Response $response, bool $throwOnRetryable): array
    {
        $requestId = $response->header('Request-Id');
        $body = $response->json() ?? [];

        if ($response->successful()) {
            return [
                'sent' => true,
                'retryable' => false,
                'id' => $body['id'] ?? null,
                'status' => $body['status'] ?? 'queued',
                'request_id' => $requestId,
            ];
        }

        $status = $response->status();
        $code = (string) ($body['code'] ?? 'http_'.$status);
        $message = (string) ($body['message'] ?? 'Reawap request failed.');
        $retryable = in_array($status, [409, 429, 500, 503], true) || $status >= 500;

        Log::warning('Reawap message request failed.', [
            'http_status' => $status,
            'code' => $code,
            'message' => $message,
            'request_id' => $body['requestId'] ?? $requestId,
            'retryable' => $retryable,
        ]);

        if ($retryable && $throwOnRetryable) {
            throw new RuntimeException("Reawap transient error ({$code}): {$message}");
        }

        return [
            'sent' => false,
            'retryable' => $retryable,
            'code' => $code,
            'message' => $message,
            'request_id' => $body['requestId'] ?? $requestId,
        ];
    }

    private function client(array $extraHeaders = [])
    {
        return Http::connectTimeout(5)
            ->timeout(15)
            ->withToken($this->apiKey)
            ->acceptJson()
            ->asJson()
            ->withHeaders($extraHeaders);
    }

    private function buildRecipientPayload(string $phone, ?string $country): array
    {
        $clean = $this->sanitizePhone($phone);
        $payload = ['to' => $clean];

        if (!str_starts_with($clean, '+')) {
            $payload['country'] = strtoupper($country ?: $this->defaultCountry);
        }

        return $payload;
    }

    private function sanitizePhone(string $phone): string
    {
        return preg_replace('/[^\d+]/', '', trim($phone)) ?? '';
    }

    private function sanitizeIdempotencyKey(string $key): string
    {
        $sanitized = preg_replace('/[^A-Za-z0-9.\-:_]/', '-', $key) ?? 'key';

        return substr($sanitized, 0, 100);
    }
}
