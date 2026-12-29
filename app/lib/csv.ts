export function csvRow(fields: string[]): string {
  return fields
    .map((field) =>
      /[",\r\n]/.test(field) ? `"${field.replace(/"/g, '""')}"` : field,
    )
    .join(",");
}
