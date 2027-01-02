// Catalogue split into parts so each file stays small. Merged by
// src/i18n/load-messages.ts. Written by the translation tool.
import api from './api.json'
import apiX from './api-x.json'
import automation from './automation.json'
import automationX from './automation-x.json'
import core from './core.json'
import coreX from './core-x.json'
import errors from './errors.json'
import errorsX from './errors-x.json'
import extra from './extra.json'
import extra10 from './extra-10.json'
import extra2 from './extra-2.json'
import extra3 from './extra-3.json'
import extra4 from './extra-4.json'
import extra5 from './extra-5.json'
import extra6 from './extra-6.json'
import extra7 from './extra-7.json'
import extra8 from './extra-8.json'
import extra9 from './extra-9.json'
import extraX from './extra-x.json'
import inbox from './inbox.json'
import inboxX from './inbox-x.json'
import sales from './sales.json'
import salesX from './sales-x.json'
import settingsA from './settings-a.json'
import settingsAX from './settings-a-x.json'
import settingsB from './settings-b.json'
import settingsBX from './settings-b-x.json'

export const PARTS: Record<string, unknown>[] = [
  api, apiX, automation, automationX, core, coreX, errors, errorsX, extra, extra10, extra2, extra3, extra4, extra5, extra6, extra7, extra8, extra9, extraX, inbox, inboxX, sales, salesX, settingsA, settingsAX, settingsB, settingsBX,
]
