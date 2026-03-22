import {
  PipeTransform,
  Injectable,
  ArgumentMetadata,
  BadRequestException,
} from '@nestjs/common';

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

@Injectable()
export class ParseUUIDPipe implements PipeTransform<string, string> {
  private readonly paramName: string;

  constructor(paramName = 'id') {
    this.paramName = paramName;
  }

  transform(value: string, metadata: ArgumentMetadata): string {
    if (!UUID_REGEX.test(value)) {
      throw new BadRequestException({
        statusCode: 400,
        error: 'VALIDATION_ERROR',
        message: `Invalid UUID format for parameter: ${metadata.data || this.paramName}`,
      });
    }
    return value;
  }
}
