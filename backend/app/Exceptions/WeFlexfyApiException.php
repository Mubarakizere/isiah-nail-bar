<?php

namespace App\Exceptions;

use RuntimeException;
use Throwable;

class WeFlexfyApiException extends RuntimeException
{
    public function __construct(
        string $message,
        private readonly int $httpStatus = 502,
        private readonly bool $uncertain = false,
        ?Throwable $previous = null
    ) {
        parent::__construct($message, $httpStatus, $previous);
    }

    public function httpStatus(): int
    {
        return $this->httpStatus;
    }

    public function isUncertain(): bool
    {
        return $this->uncertain;
    }
}
