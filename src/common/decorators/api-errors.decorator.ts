import { applyDecorators } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiConflictResponse,
  ApiForbiddenResponse,
  ApiInternalServerErrorResponse,
  ApiNotFoundResponse,
  ApiPayloadTooLargeResponse,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { ErrorResponseDto } from '../dto/error-response.dto';

export const ApiBadRequest = (description = 'Invalid request data') =>
  ApiBadRequestResponse({ description, type: ErrorResponseDto });

export const ApiNotFound = (description = 'Resource not found') =>
  ApiNotFoundResponse({ description, type: ErrorResponseDto });

export const ApiConflict = (description = 'Conflicts with existing data') =>
  ApiConflictResponse({ description, type: ErrorResponseDto });

export const ApiForbidden = (description = 'Not allowed') =>
  ApiForbiddenResponse({ description, type: ErrorResponseDto });

export const ApiPayloadTooLarge = (description = 'Upload is too large') =>
  ApiPayloadTooLargeResponse({ description, type: ErrorResponseDto });

export const ApiServerError = () =>
  ApiInternalServerErrorResponse({
    description: 'Unexpected server error',
    type: ErrorResponseDto,
  });

/** Marks a route as JWT-protected and documents the 401 it can return. */
export const ApiAuth = () =>
  applyDecorators(
    ApiBearerAuth(),
    ApiUnauthorizedResponse({
      description: 'Missing or invalid JWT',
      type: ErrorResponseDto,
    }),
  );
