<?php

namespace App\Http\Controllers;

use App\Services\ReawapService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Log;

class ReawapWebhookController extends Controller
{
    public function handle(Request $request, ReawapService $reawap): JsonResponse
    {
        $rawBody = $request->getContent();
        $signature = $request->header('Reawap-Signature');

        if (!$reawap->verifyWebhookSignature($rawBody, $signature)) {
            Log::warning('Rejected Reawap webhook with invalid signature.', [
                'delivery_id' => $request->header('Reawap-Delivery'),
                'event_header' => $request->header('Reawap-Event'),
            ]);

            return response()->json(['error' => 'Bad signature'], 400);
        }

        $payload = json_decode($rawBody, true);
        if (!is_array($payload)) {
            return response()->json(['error' => 'Invalid JSON'], 400);
        }

        $eventId = $payload['id'] ?? null;
        $eventType = $payload['type'] ?? $request->header('Reawap-Event');
        $data = is_array($payload['data'] ?? null) ? $payload['data'] : [];

        if ($eventType === 'message.failed') {
            Log::warning('Reawap WhatsApp message failed.', [
                'event_id' => $eventId,
                'message_id' => $data['id'] ?? null,
                'to' => $data['to'] ?? null,
                'error' => $data['error'] ?? null,
            ]);
        } else {
            Log::info('Reawap webhook event received.', [
                'event_id' => $eventId,
                'type' => $eventType,
                'message_id' => $data['id'] ?? null,
                'status' => $data['status'] ?? null,
            ]);
        }

        return response()->json(['received' => true]);
    }
}
