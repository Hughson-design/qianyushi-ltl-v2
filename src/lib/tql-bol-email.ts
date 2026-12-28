// TQL expects one array entry per recipient, not a comma-separated single entry.
export function tqlBolEmails(configured?: string, sender?: string, receiver?: string): string[] {
  const value = configured?.trim() || sender?.trim() || receiver?.trim() || "";
  const recipients = [...new Set(value.split(/[,;\n]+/).map((email) => email.trim()).filter(Boolean))];
  if (!recipients.length) throw new Error("Add a BOL recipient email. Contact an administrator to configure the default TQL BOL recipients.");
  if (recipients.some((email) => email.length > 100 || !/^[^\s@,;]+@[^\s@,.]+(?:\.[^\s@,.]+)+$/.test(email))) {
    throw new Error("The TQL BOL recipient email configuration is invalid. Contact an administrator.");
  }
  return recipients;
}
