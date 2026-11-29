export class CaseError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = "CaseError";
    this.status = status;
  }
}
