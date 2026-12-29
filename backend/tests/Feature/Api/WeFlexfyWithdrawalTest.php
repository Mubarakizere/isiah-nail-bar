<?php

namespace Tests\Feature\Api;

use App\Models\User;
use App\Models\WebhookLog;
use App\Models\Withdrawal;
use App\Support\ApiToken;
use Firebase\JWT\JWT;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Http\Client\Request as HttpClientRequest;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Str;
use Spatie\Permission\Models\Role;
use Tests\TestCase;

class WeFlexfyWithdrawalTest extends TestCase
{
    use RefreshDatabase;

    private const APP_ACCESS_KEY = 'app-access-key-payment-only';
    private const APP_SECRET_KEY = 'app-secret-key-payment-only';
    private const COMPANY_ACCESS_KEY = 'company-access-key-wallet';
    private const COMPANY_SECRET_KEY = 'company-secret-key-wallet-hs256';

    protected function setUp(): void
    {
        parent::setUp();

        config([
            'app.key' => '0123456789abcdef0123456789abcdef',
            'services.weflexfy.base_url' => 'https://api.weflexfy.com',
            'services.weflexfy.access_key' => self::APP_ACCESS_KEY,
            'services.weflexfy.secret_key' => self::APP_SECRET_KEY,
            'services.weflexfy.company_access_key' => self::COMPANY_ACCESS_KEY,
            'services.weflexfy.company_secret_key' => self::COMPANY_SECRET_KEY,
        ]);
    }

    public function test_withdrawals_endpoints_require_admin_role(): void
    {
        $this->getJson('/api/v1/admin/withdrawals')->assertUnauthorized();
        $this->getJson('/api/v1/admin/withdrawals/balance')->assertUnauthorized();
        $this->postJson('/api/v1/admin/withdrawals', [])->assertUnauthorized();

        // User #1 is treated as root admin by ApiTokenAuth; verify non-root provider/customer roles get 403.
        $rootAdmin = User::factory()->create();
        $rootAdmin->assignRole($this->role('admin'));

        $providerUser = User::factory()->create();
        $providerUser->assignRole($this->role('provider'));

        $this->withHeaders($this->tokenHeaders($providerUser))
            ->getJson('/api/v1/admin/withdrawals')
            ->assertForbidden();

        $customerUser = User::factory()->create();
        $customerUser->assignRole($this->role('customer'));

        $this->withHeaders($this->tokenHeaders($customerUser))
            ->postJson('/api/v1/admin/withdrawals', [])
            ->assertForbidden();
    }

    public function test_unconfigured_company_keys_do_not_fall_back_to_app_keys(): void
    {
        Http::fake();
        config([
            'services.weflexfy.company_access_key' => '',
            'services.weflexfy.company_secret_key' => '',
        ]);

        $headers = $this->adminHeaders();

        $this->withHeaders($headers)
            ->getJson('/api/v1/admin/withdrawals/balance')
            ->assertOk()
            ->assertJson([
                'success' => true,
                'configured' => false,
                'data' => null,
            ])
            ->assertJsonMissingPath('has_access_key')
            ->assertJsonMissingPath('has_secret_key');

        $this->withHeaders($headers)
            ->getJson('/api/v1/admin/withdrawals')
            ->assertOk()
            ->assertJson([
                'success' => true,
                'configured' => false,
            ])
            ->assertJsonMissingPath('has_access_key')
            ->assertJsonMissingPath('has_secret_key');

        $this->withHeaders($headers)
            ->postJson('/api/v1/admin/withdrawals', [
                'destination_provider' => 'MTN',
                'recipient_account' => '0781234567',
                'amount' => 5000,
                'expected_fee_amount' => 100,
            ])
            ->assertStatus(503)
            ->assertJson(['configured' => false]);

        Http::assertNothingSent();
    }

    public function test_balance_endpoint_uses_company_access_key(): void
    {
        Http::fake([
            'https://api.weflexfy.com/api/v1/vendor/wallet/balance' => Http::response([
                'currency' => 'RWF',
                'balance' => 25000,
                'disbursementFeeAmount' => 100,
            ], 200),
        ]);

        $this->withHeaders($this->adminHeaders())
            ->getJson('/api/v1/admin/withdrawals/balance')
            ->assertOk()
            ->assertJson([
                'success' => true,
                'configured' => true,
                'data' => [
                    'currency' => 'RWF',
                    'balance' => 25000,
                    'disbursementFeeAmount' => 100,
                ],
            ]);

        Http::assertSent(function (HttpClientRequest $request) {
            return $request->method() === 'GET'
                && $request->url() === 'https://api.weflexfy.com/api/v1/vendor/wallet/balance'
                && $request->header('access_key') === [self::COMPANY_ACCESS_KEY];
        });
    }

    public function test_admin_can_initiate_bank_withdrawal_preserving_leading_zeros(): void
    {
        Http::fake([
            'https://api.weflexfy.com/api/v1/vendor/wallet/withdraw' => Http::response([
                'disbursementId' => 123,
                'disbursementRef' => 'DISB-BK-001',
                'status' => 'PENDING',
            ], 201),
        ]);

        $requestId = (string) Str::uuid();
        $admin = User::factory()->create();
        $admin->assignRole($this->role('admin'));

        $this->withHeaders($this->tokenHeaders($admin))
            ->postJson('/api/v1/admin/withdrawals', [
                'destination_provider' => 'BK',
                'recipient_account' => '0012345678',
                'amount' => 5000,
                'expected_fee_amount' => 100,
                'request_id' => $requestId,
                'notes' => 'Supplier payout',
            ])
            ->assertCreated()
            ->assertJson([
                'success' => true,
                'data' => [
                    'request_id' => $requestId,
                    'disbursement_id' => 123,
                    'disbursement_ref' => 'DISB-BK-001',
                    'destination_provider' => 'BK',
                    'recipient_account' => '0012345678',
                    'amount' => 5000,
                    'fee_amount' => 100,
                    'total_deducted' => 5100,
                    'status' => 'PENDING',
                ],
            ]);

        Http::assertSent(function (HttpClientRequest $request) use ($requestId) {
            return $request->method() === 'POST'
                && $request->url() === 'https://api.weflexfy.com/api/v1/vendor/wallet/withdraw'
                && $request->header('access_key') === [self::COMPANY_ACCESS_KEY]
                && $request['destinationProvider'] === 'BK'
                && $request['phoneNumber'] === '0012345678'
                && $request['amount'] === 5000
                && $request['expectedFeeAmount'] === 100
                && $request['requestId'] === $requestId;
        });

        $this->assertDatabaseHas('withdrawals', [
            'user_id' => $admin->id,
            'request_id' => $requestId,
            'disbursement_ref' => 'DISB-BK-001',
            'recipient_account' => '0012345678',
            'status' => 'PENDING',
        ]);
    }

    public function test_provider_account_validation_rejects_mismatched_prefixes(): void
    {
        Http::fake();

        $this->withHeaders($this->adminHeaders())
            ->postJson('/api/v1/admin/withdrawals', [
                'destination_provider' => 'MTN',
                'recipient_account' => '0721234567',
                'amount' => 5000,
                'expected_fee_amount' => 100,
            ])
            ->assertUnprocessable()
            ->assertJsonValidationErrors(['recipient_account']);

        $this->withHeaders($this->adminHeaders())
            ->postJson('/api/v1/admin/withdrawals', [
                'destination_provider' => 'AIRTEL',
                'recipient_account' => '0781234567',
                'amount' => 5000,
                'expected_fee_amount' => 100,
            ])
            ->assertUnprocessable()
            ->assertJsonValidationErrors(['recipient_account']);

        Http::assertNothingSent();
    }

    public function test_service_unavailable_or_timeout_marks_uncertain_and_retries_with_same_request_id(): void
    {
        $attempt = 0;
        $seenRequestIds = [];
        Http::fake(function (HttpClientRequest $request) use (&$attempt, &$seenRequestIds) {
            $attempt++;
            $seenRequestIds[] = $request['requestId'];
            if ($attempt === 1) {
                return Http::response(['message' => 'Temporary recipient lookup failure'], 503);
            }
            if ($attempt === 2) {
                throw new ConnectionException('cURL timeout');
            }
            return Http::response([
                'disbursementId' => 456,
                'disbursementRef' => 'DISB-MTN-456',
                'status' => 'PENDING',
            ], 201);
        });

        $headers = $this->adminHeaders();
        $requestId = (string) Str::uuid();

        // First call -> 503 -> stored as UNCERTAIN with same requestId
        $first = $this->withHeaders($headers)
            ->postJson('/api/v1/admin/withdrawals', [
                'destination_provider' => 'MTN',
                'recipient_account' => '0781234567',
                'amount' => 5000,
                'expected_fee_amount' => 100,
                'request_id' => $requestId,
            ])
            ->assertStatus(202)
            ->assertJson([
                'success' => false,
                'uncertain' => true,
                'data' => [
                    'request_id' => $requestId,
                    'status' => 'UNCERTAIN',
                    'can_retry' => true,
                ],
            ]);

        $withdrawalId = $first->json('data.id');

        // Second call (retry) -> timeout -> remains UNCERTAIN
        $this->withHeaders($headers)
            ->postJson("/api/v1/admin/withdrawals/{$withdrawalId}/retry")
            ->assertStatus(202)
            ->assertJson([
                'uncertain' => true,
                'data' => [
                    'request_id' => $requestId,
                    'status' => 'UNCERTAIN',
                    'retry_count' => 1,
                ],
            ]);

        // Third call (retry) -> 201 -> settles as PENDING with same requestId
        $this->withHeaders($headers)
            ->postJson("/api/v1/admin/withdrawals/{$withdrawalId}/retry")
            ->assertOk()
            ->assertJson([
                'success' => true,
                'uncertain' => false,
                'data' => [
                    'request_id' => $requestId,
                    'disbursement_ref' => 'DISB-MTN-456',
                    'status' => 'PENDING',
                    'can_retry' => false,
                    'retry_count' => 2,
                ],
            ]);

        // Cannot retry a PENDING withdrawal
        $this->withHeaders($headers)
            ->postJson("/api/v1/admin/withdrawals/{$withdrawalId}/retry")
            ->assertStatus(409);

        $this->assertSame([$requestId, $requestId, $requestId], $seenRequestIds);
    }

    public function test_bad_request_from_weflexfy_marks_withdrawal_rejected(): void
    {
        Http::fake([
            'https://api.weflexfy.com/api/v1/vendor/wallet/withdraw' => Http::response([
                'message' => 'expectedFeeAmount does not match current fee (150 RWF)',
            ], 400),
        ]);

        $this->withHeaders($this->adminHeaders())
            ->postJson('/api/v1/admin/withdrawals', [
                'destination_provider' => 'MTN',
                'recipient_account' => '0781234567',
                'amount' => 5000,
                'expected_fee_amount' => 100,
            ])
            ->assertStatus(400)
            ->assertJson([
                'success' => false,
                'uncertain' => false,
                'data' => [
                    'status' => 'REJECTED',
                    'can_retry' => false,
                ],
            ]);
    }

    public function test_withdrawal_webhook_verifies_company_secret_and_processes_idempotently(): void
    {
        $withdrawal = Withdrawal::create([
            'request_id' => (string) Str::uuid(),
            'disbursement_id' => 789,
            'disbursement_ref' => 'DISB-HOOK-789',
            'destination_provider' => 'MTN',
            'recipient_account' => '0781234567',
            'amount' => 5000,
            'fee_amount' => 100,
            'total_deducted' => 5100,
            'currency' => 'RWF',
            'status' => Withdrawal::STATUS_PENDING,
        ]);

        // 1. Token signed with App secret must be rejected for withdrawal webhooks
        $wrongSecretJwt = JWT::encode([
            'disbursementRef' => 'DISB-HOOK-789',
            'status' => 'SUCCESS',
            'iat' => time(),
            'exp' => time() + 3600,
        ], self::APP_SECRET_KEY, 'HS256');

        $this->postJson('/webhook/weflexfy', [
            'token' => $wrongSecretJwt,
            'requestType' => 'withdrawal',
        ])->assertStatus(401);

        $this->assertSame(Withdrawal::STATUS_PENDING, $withdrawal->fresh()->status);

        // 2. Payment payload replayed as withdrawal must be rejected
        $paymentReplayJwt = JWT::encode([
            'requestToken' => 'req-123',
            'paymentRef' => 'PAY-123',
            'status' => 'SUCCESS',
            'exp' => time() + 3600,
        ], self::COMPANY_SECRET_KEY, 'HS256');

        $this->postJson('/webhook/weflexfy', [
            'token' => $paymentReplayJwt,
            'requestType' => 'withdrawal',
        ])->assertStatus(400);

        // 3. Valid withdrawal SUCCESS webhook updates status to COMPLETED
        $successJwt = JWT::encode([
            'disbursementRef' => 'DISB-HOOK-789',
            'status' => 'SUCCESS',
            'iat' => time(),
            'exp' => time() + 3600,
        ], self::COMPANY_SECRET_KEY, 'HS256');

        $this->postJson('/webhook/weflexfy', [
            'token' => $successJwt,
            'requestType' => 'withdrawal',
        ])->assertOk();

        $withdrawal->refresh();
        $this->assertSame(Withdrawal::STATUS_COMPLETED, $withdrawal->status);
        $this->assertNotNull($withdrawal->settled_at);

        // 4. Duplicate or conflicting FAILED webhook after settlement is a safe 200 OK no-op
        $lateFailedJwt = JWT::encode([
            'disbursementRef' => 'DISB-HOOK-789',
            'status' => 'FAILED',
            'iat' => time(),
            'exp' => time() + 3600,
        ], self::COMPANY_SECRET_KEY, 'HS256');

        $this->postJson('/api/webhook/weflexfy', [
            'token' => $lateFailedJwt,
            'requestType' => 'withdrawal',
        ])->assertOk();

        $this->assertSame(Withdrawal::STATUS_COMPLETED, $withdrawal->fresh()->status);

        $this->assertDatabaseHas('webhook_logs', [
            'type' => 'weflexfy_withdrawal',
            'status' => 'SUCCESS',
        ]);
        $this->assertSame(3, WebhookLog::where('type', 'weflexfy_withdrawal')->count());
    }

    public function test_withdrawal_failed_webhook_marks_withdrawal_failed(): void
    {
        $withdrawal = Withdrawal::create([
            'request_id' => (string) Str::uuid(),
            'disbursement_id' => 999,
            'disbursement_ref' => 'DISB-FAIL-999',
            'destination_provider' => 'BK',
            'recipient_account' => '0012345678',
            'amount' => 5000,
            'fee_amount' => 100,
            'total_deducted' => 5100,
            'currency' => 'RWF',
            'status' => Withdrawal::STATUS_WAITING_FOR_SETTLEMENT,
        ]);

        $failedJwt = JWT::encode([
            'disbursementRef' => 'DISB-FAIL-999',
            'status' => 'FAILED',
            'iat' => time(),
            'exp' => time() + 3600,
        ], self::COMPANY_SECRET_KEY, 'HS256');

        $this->postJson('/webhook/weflexfy', [
            'token' => $failedJwt,
            'requestType' => 'withdrawal',
        ])->assertOk();

        $withdrawal->refresh();
        $this->assertSame(Withdrawal::STATUS_FAILED, $withdrawal->status);
        $this->assertNotNull($withdrawal->settled_at);
    }

    private function role(string $name): Role
    {
        return Role::firstOrCreate(['name' => $name, 'guard_name' => 'web']);
    }

    private function adminHeaders(): array
    {
        $admin = User::factory()->create();
        $admin->assignRole($this->role('admin'));

        return $this->tokenHeaders($admin);
    }

    private function tokenHeaders(User $user): array
    {
        return ['Authorization' => 'Bearer '.ApiToken::issue($user)];
    }
}
