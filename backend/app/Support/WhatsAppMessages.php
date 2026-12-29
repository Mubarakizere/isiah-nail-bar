<?php

namespace App\Support;

use App\Models\Booking;
use Carbon\Carbon;

class WhatsAppMessages
{
    public static function bookingConfirmedCustomer(Booking $booking): string
    {
        $name = $booking->customer?->name ?? 'there';
        $ref = $booking->reference ?: ('#'.$booking->id);
        $date = self::formatDate($booking->date);
        $time = self::formatTime($booking->time);
        $services = self::formatServices($booking);
        $provider = $booking->provider?->name ?? 'our team';

        return "Hi {$name},\n\n"
            ."Your appointment at *Isaiah Nail Bar* is confirmed!\n\n"
            ."*Reference:* {$ref}\n"
            ."*Date:* {$date}\n"
            ."*Time:* {$time}\n"
            ."*Services:* {$services}\n"
            ."*Specialist:* {$provider}\n\n"
            ."Location: KG 4 Roundabout, Kigali\n"
            ."Questions? Call/WhatsApp 0788 421 063.\n"
            .'See you soon!';
    }

    public static function bookingConfirmedProvider(Booking $booking): string
    {
        $providerName = $booking->provider?->name ?? 'Team';
        $customerName = $booking->customer?->name ?? 'A client';
        $ref = $booking->reference ?: ('#'.$booking->id);
        $date = self::formatDate($booking->date);
        $time = self::formatTime($booking->time);
        $services = self::formatServices($booking);

        return "Hi {$providerName},\n\n"
            ."New confirmed booking ({$ref}):\n"
            ."*Client:* {$customerName}\n"
            ."*Date:* {$date}\n"
            ."*Time:* {$time}\n"
            ."*Services:* {$services}";
    }

    public static function bookingManualCustomer(Booking $booking): string
    {
        $name = $booking->customer?->name ?? 'there';
        $ref = $booking->reference ?: ('#'.$booking->id);
        $date = self::formatDate($booking->date);
        $time = self::formatTime($booking->time);
        $services = self::formatServices($booking);

        return "Hi {$name},\n\n"
            ."Your appointment at *Isaiah Nail Bar* has been scheduled.\n\n"
            ."*Reference:* {$ref}\n"
            ."*Date:* {$date}\n"
            ."*Time:* {$time}\n"
            ."*Services:* {$services}\n\n"
            .'Location: KG 4 Roundabout, Kigali. Reply or call 0788 421 063 if you need any changes.';
    }

    public static function bookingReminderCustomer(Booking $booking): string
    {
        $name = $booking->customer?->name ?? 'there';
        $time = self::formatTime($booking->time);
        $services = self::formatServices($booking);
        $provider = $booking->provider?->name ?? 'your specialist';

        return "Hi {$name},\n\n"
            ."Reminder: your appointment at *Isaiah Nail Bar* starts shortly at *{$time}*.\n"
            ."*Services:* {$services}\n"
            ."*Specialist:* {$provider}\n\n"
            .'We look forward to welcoming you at KG 4 Roundabout, Kigali!';
    }

    public static function bookingReminderProvider(Booking $booking): string
    {
        $providerName = $booking->provider?->name ?? 'Team';
        $customerName = $booking->customer?->name ?? 'Client';
        $time = self::formatTime($booking->time);
        $services = self::formatServices($booking);

        return "Hi {$providerName},\n\n"
            ."Reminder: your appointment with *{$customerName}* starts at *{$time}*.\n"
            ."*Services:* {$services}";
    }

    public static function rebookingReminder(Booking $booking): string
    {
        $name = $booking->customer?->name ?? 'there';
        $bookUrl = rtrim((string) config('app.frontend_url', env('FRONTEND_URL', 'https://isaiahnailbar.com')), '/').'/book';

        return "Hi {$name},\n\n"
            ."It has been 3 weeks since your last visit to *Isaiah Nail Bar*! Time for a fresh set or refill?\n\n"
            ."Book your next appointment online: {$bookUrl}\n"
            .'Or reply here / call 0788 421 063 and we will gladly reserve your spot.';
    }

    public static function reviewRequest(Booking $booking): string
    {
        $name = $booking->customer?->name ?? 'there';
        $frontendUrl = rtrim((string) config('app.frontend_url', env('FRONTEND_URL', 'https://isaiahnailbar.com')), '/');

        return "Hi {$name},\n\n"
            ."Thank you for visiting *Isaiah Nail Bar*! We hope you loved your experience.\n\n"
            ."If you have a moment, we would love your feedback: {$frontendUrl}";
    }

    private static function formatDate(?string $date): string
    {
        if (!$date) {
            return 'TBD';
        }

        try {
            return Carbon::parse($date)->format('D, d M Y');
        } catch (\Throwable) {
            return $date;
        }
    }

    private static function formatTime(?string $time): string
    {
        if (!$time) {
            return 'TBD';
        }

        try {
            return Carbon::parse($time)->format('H:i');
        } catch (\Throwable) {
            return $time;
        }
    }

    private static function formatServices(Booking $booking): string
    {
        if (!$booking->relationLoaded('services')) {
            $booking->load('services:id,name');
        }

        $names = $booking->services->pluck('name')->filter()->values()->all();

        return $names !== [] ? implode(', ', $names) : 'Nail Care Service';
    }
}
