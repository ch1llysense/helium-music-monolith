export class DomainError extends Error {
  constructor(message, code = 'DOMAIN_ERROR', status = 400, details = null) {
    super(message);
    this.name = this.constructor.name;
    this.code = code;
    this.status = status;
    this.details = details;
  }
}

export class ValidationError extends DomainError {
  constructor(message, details = null) {
    super(message, 'VALIDATION_ERROR', 400, details);
  }
}

export class NotFoundError extends DomainError {
  constructor(message, details = null) {
    super(message, 'NOT_FOUND', 404, details);
  }
}
