<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class Withdrawal extends Model
{
    public const MIN_AMOUNT = 500;
    public const MAX_AMOUNT = 10_000_000;

    public const MOBILE_PROVIDERS = [
        'MTN',
        'AIRTEL',
    ];

    public const BANK_PROVIDERS = [
        'BK',
        'EQUITY',
        'GTBANK',
        'I&M',
        'BOA',
        'BPR',
        'ECOBANK',
        'ACCESS',
        'COGEBANQUE',
        'BRD',
        'AB BANK',
        'UNGUKA',
    ];

    public const PROVIDERS = [
        'MTN',
        'AIRTEL',
        'BK',
        'EQUITY',
        'GTBANK',
        'I&M',
        'BOA',
        'BPR',
        'ECOBANK',
        'ACCESS',
        'COGEBANQUE',
        'BRD',
        'AB BANK',
        'UNGUKA',
    ];

    public const STATUS_INITIATED = 'INITIATED';
    public const STATUS_PENDING = 'PENDING';
    public const STATUS_WAITING_FOR_SETTLEMENT = 'WAITING_FOR_SETTLEMENT';
    public const STATUS_UNCERTAIN = 'UNCERTAIN';
    public const STATUS_COMPLETED = 'COMPLETED';
    public const STATUS_FAILED = 'FAILED';
    public const STATUS_REJECTED = 'REJECTED';

    protected $fillable = [
        'user_id',
        'request_id',
        'disbursement_id',
        'disbursement_ref',
        'destination_provider',
        'recipient_account',
        'amount',
        'fee_amount',
        'total_deducted',
        'currency',
        'status',
        'notes',
        'last_error',
        'retry_count',
        'webhook_payload',
        'last_attempted_at',
        'settled_at',
    ];

    protected $casts = [
        'user_id' => 'integer',
        'disbursement_id' => 'integer',
        'amount' => 'integer',
        'fee_amount' => 'integer',
        'total_deducted' => 'integer',
        'retry_count' => 'integer',
        'webhook_payload' => 'array',
        'last_attempted_at' => 'datetime',
        'settled_at' => 'datetime',
    ];

    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }

    public function isSettled(): bool
    {
        return in_array($this->status, [
            self::STATUS_COMPLETED,
            self::STATUS_FAILED,
        ], true);
    }

    public function canRetry(): bool
    {
        return $this->status === self::STATUS_UNCERTAIN;
    }
}
