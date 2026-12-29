<?php

namespace App\Support;

use App\Models\Booking;
use Carbon\Carbon;

/** HTML documents rendered to PDF without a Blade view dependency. */
class PdfTemplates
{
    public static function receipt(Booking $booking, ?string $logo = null): string
    {
        $booking->loadMissing(['customer.user', 'provider', 'services.category', 'pickupLocation', 'payments']);
        $totalServices = (float) $booking->services->sum('price');
        $grandTotal = $totalServices * ($booking->is_home_service ? 2 : 1) + (float) ($booking->pickup_fee ?? 0);
        $serviceRows = $booking->services->map(fn ($service) => '<tr><td>'.self::esc($service->name).'</td><td>'.self::esc($service->category?->name ?? '—').'</td><td>'.(int) ($service->duration_minutes ?? 0).' mins</td><td>RWF '.number_format((float) $service->price).'</td></tr>')->implode('');
        $logoMarkup = $logo ? '<img src="'.self::esc($logo).'" alt="Isaiah Nail Bar Logo" style="height:65px;margin-bottom:10px">' : '';
        $rows = '<tr><td class="label">Receipt ID</td><td>#'.(int) $booking->id.'</td></tr>'
            .'<tr><td class="label">Customer</td><td>'.self::esc($booking->customer?->user?->name ?? '-').'</td></tr>'
            .'<tr><td class="label">Email</td><td>'.self::esc($booking->customer?->user?->email ?? '-').'</td></tr>'
            .'<tr><td class="label">Provider</td><td>'.self::esc($booking->provider?->name ?? '-').'</td></tr>'
            .'<tr><td class="label">Date</td><td>'.self::esc(Carbon::parse($booking->date)->format('D, M j Y')).'</td></tr>'
            .'<tr><td class="label">Time</td><td>'.self::esc(Carbon::parse($booking->time)->format('h:i A')).'</td></tr>';

        if ($booking->is_home_service) {
            $rows .= '<tr><td class="label">Home service</td><td>'.self::esc($booking->address ?? '').'</td></tr>';
        } elseif ($booking->pickup_location_id) {
            $rows .= '<tr><td class="label">Transport pickup</td><td>'.self::esc($booking->pickupLocation?->name ?? 'Route').' ('.self::esc($booking->pickup_address ?? '').')</td></tr>';
        }
        $rows .= '<tr><td class="label">Payment option</td><td>'.self::esc(ucfirst((string) $booking->payment_option)).'</td></tr>';

        $paymentRows = '<tr><td class="label">Base services price</td><td>RWF '.number_format($totalServices).'</td></tr>';
        if ($booking->is_home_service) {
            $paymentRows .= '<tr><td class="label">Home service premium</td><td>+100% (RWF '.number_format($totalServices).')</td></tr>';
        } elseif ($booking->pickup_fee) {
            $paymentRows .= '<tr><td class="label">Pickup transport fee</td><td>RWF '.number_format((float) $booking->pickup_fee).'</td></tr>';
        }
        $paymentRows .= '<tr><td class="label">Grand total</td><td><strong>RWF '.number_format($grandTotal).'</strong></td></tr>';
        if ($booking->deposit_amount) {
            $paymentRows .= '<tr><td class="label">Deposit paid</td><td>RWF '.number_format((float) $booking->deposit_amount).'</td></tr>'
                .'<tr><td class="label">Remaining balance</td><td>RWF '.number_format(max(0, $grandTotal - (float) $booking->deposit_amount)).'</td></tr>';
        } else {
            $paymentRows .= '<tr><td class="label">Paid in full</td><td>Yes</td></tr>';
        }
        if ($booking->reference) {
            $paymentRows .= '<tr><td class="label">Transaction reference</td><td>'.self::esc($booking->reference).'</td></tr>';
        }
        $paymentRows .= '<tr><td class="label">Status</td><td>'.self::esc(ucfirst((string) $booking->status)).'</td></tr>';

        return '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Receipt #'.(int) $booking->id.' - Isaiah Nail Bar</title><style>'
            .'body{font-family:DejaVu Sans,sans-serif;font-size:13px;color:#333;padding:28px 38px}.center{text-align:center}.title{font-size:15px;font-weight:bold;border-bottom:2px solid #6d386a;padding:0 0 6px;margin:20px 0 10px;color:#512c50;text-transform:uppercase}'
            .'table{width:100%;border-collapse:collapse;margin-bottom:18px}.table td,.table th{padding:8px 10px;border-bottom:1px solid #e5e7eb;text-align:left;vertical-align:top}.table th{background:#f9fafb}.label{font-weight:bold;width:38%;background:#f9fafb;color:#374151}.footer{text-align:center;font-size:10px;color:#6b7280;margin-top:36px;line-height:1.6;padding-top:18px;border-top:1px solid #e5e7eb}'
            .'</style></head><body><div class="center">'.$logoMarkup.'<h2>Booking Receipt</h2><p>Isaiah Nail Bar — Kigali</p><small>Generated '.now()->format('d M Y, H:i').'</small></div>'
            .'<div class="title">Booking information</div><table class="table">'.$rows.'</table>'
            .'<div class="title">Services booked</div><table class="table"><thead><tr><th>Service</th><th>Category</th><th>Duration</th><th>Price</th></tr></thead><tbody>'.$serviceRows.'</tbody></table>'
            .'<div class="title">Payment summary</div><table class="table">'.$paymentRows.'</table>'
            .'<div class="footer">Digitally generated receipt, valid without signature.<br>Cancellations should be made at least 48 hours before the appointment.<br>© '.date('Y').' Isaiah Nail Bar · KG 4 Roundabout, Kigali · Tel: 0788 421 063 · Instagram: @isaiahnailbar</div></body></html>';
    }

    public static function revenueReport(iterable $bookings, float|int $total, string $from, string $to): string
    {
        $gross = (float) $total;
        $fee = round($gross * 0.05);
        $net = $gross - $fee;
        $count = 0;
        $rows = '';
        foreach ($bookings as $booking) {
            $count++;
            $paid = (float) $booking->payments->where('status', 'paid')->sum('amount');
            $bookingFee = round($paid * 0.05);
            $bookingNet = $paid - $bookingFee;
            $customerName = $booking->customer?->name ?: ($booking->customer?->user?->name ?? '-');
            $rows .= '<tr>'
                .'<td>'.self::esc($booking->reference ?: ('INB-'.str_pad((string) $booking->id, 5, '0', STR_PAD_LEFT))).'</td>'
                .'<td>'.self::esc($customerName).'</td>'
                .'<td>'.self::esc($booking->services->pluck('name')->join(', ') ?: '-').'</td>'
                .'<td>'.self::esc($booking->date).'</td>'
                .'<td class="num">'.number_format($paid).'</td>'
                .'<td class="num">-'.number_format($bookingFee).'</td>'
                .'<td class="num"><strong>'.number_format($bookingNet).'</strong></td>'
                .'</tr>';
        }
        if ($rows === '') {
            $rows = '<tr><td colspan="7" style="text-align:center;color:#666">No bookings in this period.</td></tr>';
        }

        return '<!doctype html><html><head><meta charset="utf-8"><title>Payout Report</title><style>'
            .'body{font:11.5px DejaVu Sans,sans-serif;color:#1f2937;padding:18px}'
            .'h2{margin:0 0 4px;font-size:18px;color:#121114}'
            .'.meta{margin:0 0 16px;color:#6b7280;font-size:11px}'
            .'.cards{width:100%;border-collapse:separate;border-spacing:8px 0;margin:0 -8px 18px}'
            .'.card{background:#f9fafb;border:1px solid #e5e7eb;padding:10px 12px;width:25%}'
            .'.card-dark{background:#121114;color:#fff;border:1px solid #121114;padding:10px 12px;width:25%}'
            .'.label{font-size:9px;text-transform:uppercase;letter-spacing:0.06em;color:#6b7280;margin-bottom:4px}'
            .'.card-dark .label{color:#d8bc87}'
            .'.value{font-size:15px;font-weight:bold}'
            .'table.data{width:100%;border-collapse:collapse;margin-top:10px}'
            .'table.data th,table.data td{border-bottom:1px solid #e5e7eb;padding:7px 8px;text-align:left}'
            .'table.data th{background:#f3f4f6;font-size:10px;text-transform:uppercase;color:#4b5563}'
            .'.num{text-align:right;white-space:nowrap}'
            .'.footer{margin-top:28px;text-align:center;font-size:10px;color:#9ca3af}'
            .'</style></head><body>'
            .'<h2>Isaiah Nail Bar — Payout Report</h2>'
            .'<p class="meta">'.self::esc($from).' to '.self::esc($to).' &middot; Generated '.now()->format('Y-m-d H:i').'</p>'
            .'<table class="cards"><tr>'
            .'<td class="card"><div class="label">Bookings</div><div class="value">'.$count.'</div></td>'
            .'<td class="card"><div class="label">Gross Paid (RWF)</div><div class="value">'.number_format($gross).'</div></td>'
            .'<td class="card"><div class="label">Gate Fee 5% (RWF)</div><div class="value">-'.number_format($fee).'</div></td>'
            .'<td class="card-dark"><div class="label">To Receive (RWF)</div><div class="value">'.number_format($net).'</div></td>'
            .'</tr></table>'
            .'<table class="data"><thead><tr><th>Ref</th><th>Client</th><th>Service</th><th>Date</th><th class="num">Paid</th><th class="num">5% Fee</th><th class="num">Net</th></tr></thead><tbody>'.$rows.'</tbody></table>'
            .'<div class="footer">Isaiah Nail Bar &middot; Period payout statement</div></body></html>';
    }

    public static function providerEarnings(iterable $bookings, float|int $total, string $providerName, string $today): string
    {
        $rows = '';
        foreach ($bookings as $row) {
            $rows .= '<tr><td>'.self::esc(Carbon::parse($row->date)->format('M d, Y')).'</td><td>'.self::esc(Carbon::parse($row->time)->format('H:i')).'</td><td>'.self::esc($row->name).'</td><td>'.number_format((float) $row->price).'</td></tr>';
        }
        if ($rows === '') {
            $rows = '<tr><td colspan="4">No completed bookings found.</td></tr>';
        }

        return '<!doctype html><html><head><meta charset="utf-8"><title>Provider Earnings Report</title><style>body{font:12px DejaVu Sans,sans-serif}table{width:100%;border-collapse:collapse;margin-top:20px}th,td{border:1px solid #000;padding:6px;text-align:left}th{background:#eee}.total{text-align:right;margin-top:20px}</style></head><body><h2>Earnings Report</h2><p>Provider: '.self::esc($providerName).'</p><p>Date: '.self::esc($today).'</p><table><thead><tr><th>Date</th><th>Time</th><th>Service</th><th>Amount (RWF)</th></tr></thead><tbody>'.$rows.'</tbody></table><h3 class="total">Total Revenue: RWF '.number_format((float) $total).'</h3></body></html>';
    }

    private static function esc(mixed $value): string
    {
        return htmlspecialchars((string) $value, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');
    }
}
