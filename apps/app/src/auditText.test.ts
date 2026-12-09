import type { AuditEvent } from '@beer-die/core';
import { describe, expect, it } from 'vitest';
import { actorName, describeEvent, participation } from './auditText';

const ANA = '0199f3a2-5c1e-7a00-8000-00000000000a';
const BO = '0199f3a2-5c1e-7a00-8000-00000000000b';

const base = {
  id: '0199f3a2-5c1e-7a00-8000-0000000000e1',
  createdAt: '2026-10-17T12:00:00.000Z',
  actor: { membershipId: ANA, displayName: 'Ana' },
  actorWasParticipant: false,
  targetType: 'membership',
} as const;

const INVITE = '0199f3a2-5c1e-7a00-8000-0000000000f1';
const LEAGUE = '0199f3a2-5c1e-7a00-8000-0000000000c1';

// A promotion made from the server's command line, which no member made.
const operatorPromotion: AuditEvent = {
  ...base,
  actor: null,
  action: 'member.promoted_by_operator',
  targetId: BO,
  player: { membershipId: BO, displayName: 'Bo' },
  details: {},
};

function roleChange(player: string, name: string, after: 'member' | 'commissioner'): AuditEvent {
  return {
    ...base,
    action: 'member.role_changed',
    targetId: player,
    player: { membershipId: player, displayName: name },
    details: { before: after === 'member' ? 'commissioner' : 'member', after },
  };
}

describe('describeEvent', () => {
  it('says who an approval let into the league', () => {
    const event: AuditEvent = {
      ...base,
      action: 'member.approved',
      targetId: BO,
      player: { membershipId: BO, displayName: 'Bo' },
      details: {},
    };

    expect(describeEvent(event)).toEqual({
      summary: 'approved Bo to join the league',
      lines: [],
    });
    expect(participation(event)).toBe('');
  });

  it('says who was made a commissioner', () => {
    expect(describeEvent(roleChange(BO, 'Bo', 'commissioner')).summary).toBe(
      'made Bo a commissioner',
    );
  });

  it('says who was made a member again', () => {
    expect(describeEvent(roleChange(BO, 'Bo', 'member')).summary).toBe('made Bo a member');
  });

  it('says a commissioner who demoted themselves stepped down', () => {
    expect(describeEvent(roleChange(ANA, 'Ana', 'member')).summary).toBe(
      'stepped down as commissioner',
    );
  });

  it('says a join request was turned down, without naming who asked', () => {
    const event: AuditEvent = {
      ...base,
      action: 'member.rejected',
      targetType: 'league',
      targetId: LEAGUE,
      details: {},
    };

    expect(describeEvent(event)).toEqual({
      summary: 'turned down a request to join the league',
      lines: [],
    });
  });

  it('says how many people a new invite link admits', () => {
    const created = (maxJoins: number): AuditEvent => ({
      ...base,
      action: 'invite.created',
      targetType: 'invite',
      targetId: INVITE,
      details: { maxJoins },
    });

    expect(describeEvent(created(10)).summary).toBe('created an invite link for up to 10 people');
    expect(describeEvent(created(1)).summary).toBe('created an invite link for up to 1 person');
  });

  it('says an invite link was revoked', () => {
    const event: AuditEvent = {
      ...base,
      action: 'invite.revoked',
      targetType: 'invite',
      targetId: INVITE,
      details: {},
    };

    expect(describeEvent(event)).toEqual({ summary: 'revoked an invite link', lines: [] });
  });

  it('says who the server operator made a commissioner', () => {
    expect(describeEvent(operatorPromotion).summary).toBe('made Bo a commissioner');
  });
});

describe('actorName', () => {
  it('names the commissioner who acted', () => {
    expect(actorName(roleChange(BO, 'Bo', 'commissioner'))).toBe('Ana');
  });

  it('names the server operator when no member acted', () => {
    expect(actorName(operatorPromotion)).toBe('The server operator');
  });
});
