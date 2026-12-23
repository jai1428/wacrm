import { describe, expect, it } from 'vitest'
import { activeMentionQuery, insertMention, matchMembers, mentionedUserIds } from './mentions'

const team = [
  { user_id: 'u1', full_name: 'Jaideep Kumar' },
  { user_id: 'u2', full_name: 'Raj' },
  { user_id: 'u3', full_name: 'Raj Malhotra' },
  { user_id: 'u4', full_name: 'Sneha Roy' },
]

describe('mentions', () => {
  it('finds the name being typed', () => {
    expect(activeMentionQuery('Please call @Sne')).toBe('Sne')
    expect(activeMentionQuery('@')).toBe('')
    expect(activeMentionQuery('email me@x.com')).toBeNull()
    expect(activeMentionQuery('done @Sneha Roy ')).toBeNull()
  })

  it('suggests teammates, starting matches first, never yourself', () => {
    expect(matchMembers(team, 'ra', 'u1').map((m) => m.user_id)).toEqual(['u2', 'u3'])
    expect(matchMembers(team, 'roy', 'u1').map((m) => m.user_id)).toEqual(['u4'])
    expect(matchMembers(team, '', 'u4').map((m) => m.user_id)).not.toContain('u4')
  })

  it('inserts the full name', () => {
    expect(insertMention('ask @sne', 'Sneha Roy')).toBe('ask @Sneha Roy ')
  })

  it('reads who was mentioned', () => {
    expect(mentionedUserIds('@Raj Malhotra please call. cc @Sneha Roy', team, 'u1').sort()).toEqual(['u3', 'u4'])
    expect(mentionedUserIds('@Raj, can you check?', team)).toEqual(['u2'])
    expect(mentionedUserIds('@Rajesh will do it', team)).toEqual([])
    expect(mentionedUserIds('note to @Jaideep Kumar', team, 'u1')).toEqual([])
  })
})
