import { SIGN_IN_CODE_LENGTH } from '@beer-die/core';

// What a sign-in or deletion code field holds after a keystroke or paste: upper case, and only
// the characters a code can have, plus the hyphen mail shows it with ("ABCD-EFGH"). The length
// cap comes after the filter, so a code pasted with spaces or a line break around it isn't cut
// off before they're dropped, as the field's own maxLength would. The server reads the result
// without the hyphen, and O, I, and L as the digits they look like.
export function codeFieldText(typed: string): string {
  return typed
    .toUpperCase()
    .replace(/[^0-9A-Z-]/g, '')
    .slice(0, SIGN_IN_CODE_LENGTH + 1);
}
