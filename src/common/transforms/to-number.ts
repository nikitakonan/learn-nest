/**
 * class-transformer helper for numbers sent as strings (query params,
 * multipart form-data). A blank value counts as missing rather than as 0.
 */
export const toNumber = ({ value }: { value: unknown }) =>
  value === '' || value === null || value === undefined
    ? undefined
    : Number(value);
