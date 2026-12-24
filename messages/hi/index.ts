// Hindi catalogue, split into parts so each file stays small. Merged by
// src/i18n/load-messages.ts and by the parity test.
import core from './core.json'
import coreX from './core-x.json'
import inbox from './inbox.json'
import sales from './sales.json'
import automation from './automation.json'
import settingsA from './settings-a.json'
import settingsB from './settings-b.json'
import settingsBX from './settings-b-x.json'
import errors from './errors.json'
import errorsX from './errors-x.json'
import api from './api.json'

export const HI_PARTS: Record<string, unknown>[] = [
  core, coreX, inbox, sales, automation, settingsA, settingsB, settingsBX, errors, errorsX, api,
]
