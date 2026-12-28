<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('withdrawals', function (Blueprint $table) {
            $table->id();
            $table->foreignId('user_id')->nullable()->constrained()->nullOnDelete();
            $table->uuid('request_id')->unique();
            $table->unsignedBigInteger('disbursement_id')->nullable()->index();
            $table->string('disbursement_ref')->nullable()->unique();
            $table->string('destination_provider', 32);
            $table->string('recipient_account', 64);
            $table->unsignedBigInteger('amount');
            $table->unsignedBigInteger('fee_amount')->default(0);
            $table->unsignedBigInteger('total_deducted');
            $table->string('currency', 8)->default('RWF');
            $table->string('status', 40)->default('INITIATED')->index();
            $table->string('notes', 500)->nullable();
            $table->text('last_error')->nullable();
            $table->unsignedInteger('retry_count')->default(0);
            $table->json('webhook_payload')->nullable();
            $table->timestamp('last_attempted_at')->nullable();
            $table->timestamp('settled_at')->nullable();
            $table->timestamps();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('withdrawals');
    }
};
