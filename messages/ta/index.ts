// Catalogue split into parts so each file stays small. Merged by
// src/i18n/load-messages.ts. Written by the translation tool.
import api from './api.json'
import apiX from './api-x.json'
import automation from './automation.json'
import automation2 from './automation-2.json'
import automationX from './automation-x.json'
import core from './core.json'
import core2 from './core-2.json'
import coreX from './core-x.json'
import errors from './errors.json'
import errorsX from './errors-x.json'
import extra from './extra.json'
import extra2 from './extra-2.json'
import extra3 from './extra-3.json'
import extra4 from './extra-4.json'
import extra5 from './extra-5.json'
import extra6 from './extra-6.json'
import extra7 from './extra-7.json'
import extra8 from './extra-8.json'
import extraX from './extra-x.json'
import inbox from './inbox.json'
import inboxX from './inbox-x.json'
import sales from './sales.json'
import salesX from './sales-x.json'
import settingsA from './settings-a.json'
import settingsA2 from './settings-a-2.json'
import settingsAX from './settings-a-x.json'
import settingsB from './settings-b.json'
import settingsBX from './settings-b-x.json'

export const PARTS: Record<string, unknown>[] = [
  api, apiX, automation, automation2, automationX, core, core2, coreX, errors, errorsX, extra, extra2, extra3, extra4, extra5, extra6, extra7, extra8, extraX, inbox, inboxX, sales, salesX, settingsA, settingsA2, settingsAX, settingsB, settingsBX,
]
