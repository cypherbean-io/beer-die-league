import { SignInCode } from '@beer-die/core';
import { describe, expect, it } from 'vitest';
import { codeFieldText } from './codeInput';

describe('codeFieldText', () => {
  it('keeps a code pasted with spaces around its hyphen whole', () => {
    expect(codeFieldText('ABCD - EFGH')).toBe('ABCD-EFGH');
  });

  it('keeps a code pasted with surrounding whitespace whole, in upper case', () => {
    expect(codeFieldText(' abcd-efgh\n')).toBe('ABCD-EFGH');
  });

  it('keeps the code as mailed unchanged', () => {
    expect(codeFieldText('ABCD-EFGH')).toBe('ABCD-EFGH');
  });

  it('stops at nine characters, the length of a code as mailed', () => {
    expect(codeFieldText('ABCD-EFGH-JKMN')).toBe('ABCD-EFGH');
  });

  it.each(['ABCD - EFGH', ' abcd-efgh\n', 'abcdefgh', '  ABCD EFGH  '])(
    'gives the server a code it reads: %j',
    (typed) => {
      expect(SignInCode.safeParse(codeFieldText(typed)).success).toBe(true);
    },
  );
});
