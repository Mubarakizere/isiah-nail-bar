<?php

namespace Tests\Feature\Api;

use App\Jobs\SendBookingReminder;
use App\Mail\BookingReminderMail;
use App\Mail\ProviderBookingReminderMail;
use App\Models\Booking;
use App\Models\Customer;
use App\Models\Provider;
use App\Models\Service;
use App\Services\ReawapService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Mail;
use Tests\TestCase;

class ReawapIntegrationTest extends TestCase
{
    use RefreshDatabase;

    public function test_reawap_service_sends_text_with_idempotency_and_default_country_for_local_numbers(): void
    {
        config()->set('services.reawap.enabled', true);
        config()->set('services.reawap.api_key', 'rw_live_test_key');
        config()->set('services.reawap.base_url', 'https://reawap.com/api/v1');
        config()->set('services.reawap.default_country', 'RW');

        Http::fake([
            'https://reawap.com/api/v1/messages' => Http::response([
                'id' => 'msg_123',
                'status' => 'queued',
            ], 202, ['Request-Id' => 'req_abc']),
        ]);

        $result = app(ReawapService::class)->sendText(
            '0788 421 063',
            'Hello from Isaiah Nail Bar',
            'booking-reminder-1-customer'
        );

        $this->assertTrue($result['sent']);
        $this->assertSame('msg_123', $result['id']);
        $this->assertSame('queued', $result['status']);

        Http::assertSent(function ($request) {
            return $request->url() === 'https://reawap.com/api/v1/messages'
                && $request->hasHeader('Authorization', 'Bearer rw_live_test_key')
                && $request->hasHeader('Idempotency-Key', 'booking-reminder-1-customer')
                && $request['to'] === '0788421063'
                && $request['country'] === 'RW'
                && $request['text'] === 'Hello from Isaiah Nail Bar';
        });
    }

    public function test_reawap_webhook_verifies_hmac_signature_and_rejects_invalid(): void
    {
        config()->set('services.reawap.webhook_secret', 'whsec_test_secret');

        $payload = json_encode([
            'id' => 'evt_1',
            'type' => 'message.delivered',
            'data' => ['id' => 'msg_1', 'status' => 'delivered'],
        ], JSON_THROW_ON_ERROR);

        $timestamp = time();
        $sig = hash_hmac('sha256', "{$timestamp}.{$payload}", 'whsec_test_secret');

        $this->withHeaders([
            'Reawap-Signature' => "t={$timestamp},v1={$sig}",
            'Content-Type' => 'application/json',
        ])->postJson('/api/webhook/reawap', json_decode($payload, true))
            ->assertOk()
            ->assertJson(['received' => true]);

        $this->withHeaders([
            'Reawap-Signature' => "t={$timestamp},v1=deadbeef",
            'Content-Type' => 'application/json',
        ])->postJson('/api/webhook/reawap', json_decode($payload, true))
            ->assertStatus(400);
    }

    public function test_booking_reminder_job_sends_both_email_and_whatsapp(): void
    {
        config()->set('services.reawap.enabled', true);
        config()->set('services.reawap.api_key', 'rw_live_test_key');
        config()->set('services.reawap.base_url', 'https://reawap.com/api/v1');
        config()->set('services.reawap.default_country', 'RW');

        Mail::fake();
        Http::fake([
            'https://reawap.com/api/v1/messages' => Http::response([
                'id' => 'msg_rem_1',
                'status' => 'queued',
            ], 202),
        ]);

        $customer = Customer::create([
            'name' => 'Grace Client',
            'email' => 'grace@example.com',
            'phone' => '+250788111222',
        ]);

        $provider = Provider::create([
            'name' => 'Aline Nail Tech',
            'email' => 'aline@example.com',
            'phone' => '+250788333444',
            'active' => true,
        ]);

        $service = Service::create([
            'name' => 'Gel Manicure',
            'price' => 25000,
            'duration_minutes' => 60,
            'active' => true,
        ]);

        $future = now()->addMinutes(10);
        $booking = Booking::create([
            'customer_id' => $customer->id,
            'provider_id' => $provider->id,
            'date' => $future->toDateString(),
            'time' => $future->format('H:i:s'),
            'status' => 'accepted',
            'reference' => 'INB-TEST-01',
            'reminder_sent' => false,
        ]);
        $booking->services()->attach($service->id, [
            'price_at_booking' => 25000,
            'duration_minutes_at_booking' => 60,
        ]);

        (new SendBookingReminder($booking->id))->handle();

        Mail::assertSent(BookingReminderMail::class);
        Mail::assertSent(ProviderBookingReminderMail::class);

        Http::assertSentCount(2);

        $booking->refresh();
        $this->assertTrue((bool) $booking->reminder_sent);
        $this->assertArrayHasKey('customer_email', $booking->reminder_delivery_status);
        $this->assertArrayHasKey('customer_whatsapp', $booking->reminder_delivery_status);
        $this->assertArrayHasKey('provider_whatsapp', $booking->reminder_delivery_status);
    }
}
