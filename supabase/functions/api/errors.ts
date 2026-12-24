/** An answer the person should see: HTTP status plus a plain message. */
export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}
