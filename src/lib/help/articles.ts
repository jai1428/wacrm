import { BRAND } from '@/lib/brand'
/**
 * Help center articles (roadmap #19). Plain, short how-tos for the
 * features Metawox has today. Each section is a heading with steps or
 * paragraphs; `links` point to the screen the article is about.
 */

export interface HelpSection {
  heading?: string;
  paragraphs?: string[];
  steps?: string[];
}

export interface HelpArticle {
  slug: string;
  title: string;
  category: HelpCategory;
  summary: string;
  sections: HelpSection[];
  links?: { label: string; href: string }[];
}

export type HelpCategory = 'Getting started' | 'Leads and contacts' | 'Messaging' | 'Automation' | 'Sales' | 'Team and account';

export const HELP_CATEGORIES: HelpCategory[] = [
  'Getting started',
  'Leads and contacts',
  'Messaging',
  'Automation',
  'Sales',
  'Team and account',
];

export const HELP_ARTICLES: HelpArticle[] = [
  {
    slug: 'connect-whatsapp',
    title: 'Connect your WhatsApp number',
    category: 'Getting started',
    summary: 'Link your WhatsApp Business number so chats, broadcasts and automations can run.',
    sections: [
      {
        steps: [
          'Go to Settings → WhatsApp.',
          'Enter the details of your WhatsApp Business account from Meta (phone number ID, business account ID and access token), or follow the on-screen steps.',
          'Save. When the status shows Connected, new messages start arriving in your inbox.',
        ],
      },
      {
        heading: 'Good to know',
        paragraphs: [
          `Meta bills your WhatsApp Business account for template messages. ${BRAND.name} adds a small fee per delivered template, paid from your message wallet.`,
          'Your number\'s quality rating and daily sending limit are shown when you send a broadcast.',
        ],
      },
    ],
    links: [{ label: 'Open WhatsApp settings', href: '/settings?tab=whatsapp' }],
  },
  {
    slug: 'import-contacts',
    title: 'Add and import contacts',
    category: 'Getting started',
    summary: 'Add people one by one or upload a CSV file, including tags and your own fields.',
    sections: [
      {
        heading: 'Add one contact',
        steps: ['Go to Contacts and choose Add Contact.', 'Enter the phone number with its country code, for example +91 98765 43210.', 'Fill in any details, including required fields, and save.'],
      },
      {
        heading: 'Import a file',
        steps: [
          'Prepare a CSV with a "phone" column. Optional columns: name, email, company and tags (separate tags with commas).',
          'Go to Contacts → Import and choose the file. You see a preview first.',
          'Any other columns are listed under "Other columns in your file". Columns named like one of your fields (for example "budget") are matched for you; pick a field for the rest or leave them out.',
          `Import. Numbers already in ${BRAND.name} are skipped, and values that don't fit a field (like text in a date field) are left out and counted.`,
        ],
      },
    ],
    links: [{ label: 'Open Contacts', href: '/contacts' }],
  },
  {
    slug: 'custom-fields',
    title: 'Set up your own fields',
    category: 'Leads and contacts',
    summary: 'Track exactly what your business needs on leads, deals and companies.',
    sections: [
      {
        steps: [
          'Go to Settings → Fields & tags, then the Custom fields card.',
          'Pick Leads, Deals or Companies, then add a field.',
          'Choose a type: short or long text, number, amount (₹), date, date and time, dropdown, multi-select, yes/no, email, phone or link.',
          'Optionally add help text, a default value and a section, and mark it Required.',
        ],
      },
      {
        heading: 'Required fields',
        paragraphs: ['A required field must be filled when a teammate adds or edits a record by hand. Leads that arrive on WhatsApp are never blocked.'],
      },
      {
        heading: 'Who can see a field',
        paragraphs: ['Set a field to Everyone, Agents and above, or Admins and owner only. People below that role don\'t see the field or its values, and can\'t filter by it.'],
      },
      {
        heading: 'Starter packs',
        paragraphs: ['On the same page, the Industry starter pack card adds ready-made fields, lead outcomes and a pipeline for real estate, education, clinics, loans and insurance, travel, e-commerce, automobile or agencies. It only adds what\'s missing.'],
      },
      {
        heading: 'Where fields show up',
        paragraphs: [
          'On the contact page, in the add/edit forms, as columns on the Contacts page (if you turn that on), next to the chat in the inbox, and in the Fields filter.',
          'Flows can save a customer\'s answer into a field, and broadcasts can use field values in template variables.',
        ],
      },
    ],
    links: [{ label: 'Open Fields & tags', href: '/settings?tab=fields' }],
  },
  {
    slug: 'links-and-qr',
    title: 'WhatsApp links, QR codes and website button',
    category: 'Getting started',
    summary: 'Let people start a chat from ads, posters and your website, and see which link brought each lead.',
    sections: [
      {
        steps: [
          'Open Links & QR in the menu.',
          'Write the message people will send, then copy the link or download the QR code.',
          `Create short links (${BRAND.domain}/l/your-name) to count opens per poster, ad or campaign.`,
          'Copy the website chat button snippet into your site.',
        ],
      },
      {
        heading: 'Know which link a lead came from',
        paragraphs: ['Give each short link its own pre-filled message, such as "Hi, I saw your Diwali poster". When a new lead sends that message, they are credited to the link. Each link shows its opens and leads, and the dashboard shows where leads come from.'],
      },
    ],
    links: [{ label: 'Open Links & QR', href: '/links' }],
  },
  {
    slug: 'templates',
    title: 'Message templates',
    category: 'Messaging',
    summary: 'Templates are pre-approved messages you need for broadcasts and for writing first.',
    sections: [
      {
        paragraphs: ['WhatsApp only lets businesses message freely within 24 hours of the customer\'s last message. Outside that window, and for broadcasts, you must use a template approved by Meta.'],
      },
      {
        steps: [
          'Open Templates in the menu.',
          'Start from the template library or write your own. The phone preview shows how it will look.',
          'Add variables like {{1}} for a name or amount, then submit it to Meta.',
          `Approval usually takes minutes to a few hours. Its status updates in ${BRAND.name}.`,
        ],
      },
    ],
    links: [{ label: 'Open Templates', href: '/templates' }],
  },
  {
    slug: 'reopen-chat',
    title: 'Reopen a chat after 24 hours',
    category: 'Messaging',
    summary: 'Restart a quiet conversation in one click.',
    sections: [
      {
        steps: [
          'Go to Settings → Inbox and pick your "reopen chat" template (an approved template, such as a friendly check-in).',
          'In the inbox, when a chat has been quiet for more than 24 hours, a Reopen chat button appears above the message box.',
          'Click it to send the template. When the customer replies, the 24-hour window opens again.',
        ],
      },
    ],
    links: [{ label: 'Open Inbox settings', href: '/settings?tab=inbox' }],
  },
  {
    slug: 'broadcasts',
    title: 'Send a broadcast',
    category: 'Messaging',
    summary: 'Send one approved template to many people, then follow up on the results.',
    sections: [
      {
        steps: [
          'Go to Broadcasts → New broadcast.',
          'Choose the audience: all contacts, tags, a custom field, a CSV file or a saved segment. You can leave out tags and limit to a country.',
          'Pick the template and fill its variables from contact details, custom fields, file columns or fixed text.',
          'Send now or schedule it. Your daily sending limit is shown before you send.',
        ],
      },
      {
        heading: 'After sending',
        paragraphs: ['The broadcast page shows delivered, read, replied and failed, with the reason for each failure. You can send a follow-up to any group, for example everyone who read but didn\'t reply.'],
      },
      {
        heading: 'Send now or schedule',
        paragraphs: [
          `On the last step choose Send now or Schedule for later and pick a day and time (up to 60 days ahead). ${BRAND.name} suggests the best times for your customers from Templates → Performance. ${BRAND.name} sends broadcasts from its servers, so you can close the page once it has started or been scheduled.`,
          'A scheduled broadcast shows on its page with Send now and Cancel schedule. Cancelling turns it back into a draft.',
        ],
      },
      {
        heading: 'A/B test a broadcast',
        paragraphs: [
          'On the last step switch on A/B test this broadcast and add up to three more versions (another template, wording or image). Choose how many people get the test (10% to 50%), how long to wait, what decides the winner (replies, reads, button taps or sales) and whether the winner goes to everyone else by itself or after you approve.',
          'The test page shows each version\'s results and how sure the lead is. You can send any version to the rest early, or cancel the test so nobody else gets it. Results also count towards the template scores on Templates → Performance.',
        ],
      },
      {
        heading: 'Broadcast safety',
        paragraphs: [
          `${BRAND.name} sends broadcasts at a steady pace and watches them while they go out. It slows down when your number's or the template's quality is medium, and pauses the broadcast by itself when Meta starts limiting your number, the quality drops to low, more than 3% of the people reached ask you to stop or turn off your messages, or 30% or more of the messages fail.`,
          'Owners and admins get a notification. The broadcast page says why it paused and what to change; press Resume to send to the people still waiting. If the problem is still there, it pauses again.',
        ],
      },
    ],
    links: [{ label: 'New broadcast', href: '/broadcasts/new' }],
  },
  {
    slug: 'automations-and-flows',
    title: 'Automations, sequences and flows',
    category: 'Automation',
    summary: 'Reply, tag, assign and follow up automatically.',
    sections: [
      {
        heading: 'Automations',
        paragraphs: [
          'An automation starts on an event (a new message, a keyword, a tag added and more) and runs steps such as sending a message or template, adding a tag, assigning the chat, updating a field or waiting.',
          'Start from a ready-made automation, such as a welcome message or a lead follow-up sequence. Turn on "Stop when the contact replies" for follow-up sequences.',
        ],
      },
      {
        heading: 'Flows',
        paragraphs: [
          'A flow is a guided chat: questions, buttons and lists, with branches. Use it for lead qualification, booking or FAQs.',
          'On a question, button or list step, choose "Save the answer to a lead field" to keep the customer\'s answer on their lead.',
        ],
      },
    ],
    links: [
      { label: 'Open Automations', href: '/automations' },
      { label: 'Open Flows', href: '/flows' },
    ],
  },
  {
    slug: 'ai-insights-and-follow-up',
    title: 'AI Insights and AI follow-up',
    category: 'Automation',
    summary: 'Let AI sum up closed chats and nudge leads who go quiet.',
    sections: [
      {
        paragraphs: [`Both use your AI setup in AI Agents → Setup. With ${BRAND.name} AI, each use is paid from the AI wallet, and both stop when it runs out. An owner or admin turns them on under "More AI help".`],
      },
      {
        heading: 'AI Insights',
        paragraphs: [
          'A few minutes after a chat is closed, AI notes what it was about (for example Pricing, Booking or Complaint), how the customer felt (positive, neutral or negative) and a one-line summary.',
          'The Insights tab in AI Agents shows your resolution rate, how customers felt by day, the most common reasons people message you, and the latest closed chats.',
        ],
      },
      {
        heading: 'AI follow-up',
        paragraphs: [
          'When a lead goes quiet after your reply, AI sends one short, polite nudge in their language, picking up where the chat left off. You choose how long to wait (1 to 20 hours) and the hours it may send.',
          'It only sends while WhatsApp\'s 24-hour window is open, at most once until the lead writes again, and never to closed chats, leads with a closed outcome, chats where AI was handed off to a person, or anyone who asked you to stop.',
        ],
      },
    ],
    links: [{ label: 'Open AI Agents', href: '/agents' }],
  },
  {
    slug: 'ai-sales-assistant',
    title: 'AI sales assistant in the inbox',
    category: 'Messaging',
    summary: 'One-tap reply suggestions in the customer\'s language, and a quick brief of any chat with a lead score.',
    sections: [
      {
        paragraphs: [`Uses your AI setup in AI Agents → Setup. With ${BRAND.name} AI, each use is paid from the AI wallet. Nothing is sent to the customer until you press Send.`],
      },
      {
        heading: 'Suggested replies',
        paragraphs: [
          'In a chat, press the sparkle button next to the message box. You get three replies: an answer, a question that helps you understand what they need, and one that moves to the next step (a call, a visit, a quote or an order). Tap one to put it in the message box, change it if you like, and send.',
          'Replies come in the language and script the customer writes in, including Hinglish. They use your business details and knowledge base. If those don\'t cover the question, you\'ll see a warning and the replies won\'t promise anything, so check before sending.',
        ],
      },
      {
        heading: 'AI brief and lead score',
        paragraphs: [
          'In the contact panel, press Brief me. AI reads the chat and shows a lead score from 0 to 100 (hot, warm or cold), what the chat is about, how the customer feels, up to three key points and the next step to take. Everyone on your team sees the same brief, with how many messages came in since it was made; press Refresh to update it.',
          'Owners and admins can turn on Catch-up briefs in AI Agents → Setup → More AI help, so chats with 12 or more messages are briefed automatically when someone opens them.',
        ],
      },
    ],
    links: [{ label: 'Open the inbox', href: '/inbox' }, { label: 'Open AI Agents', href: '/agents' }],
  },
  {
    slug: 'ai-usage-limits',
    title: 'AI usage, limits and the AI log',
    category: 'Team and account',
    summary: 'See every AI use in your workspace, choose who can use each AI tool, and set monthly and daily AI limits.',
    sections: [
      {
        paragraphs: [
          'Owners and admins find this in AI Agents → Usage & limits. It covers all AI in the workspace: auto-reply, suggested replies, AI briefs, drafts, translation, insights, follow-ups, intent capture, the website chat, knowledge search, the voice agent and the playground.',
        ],
      },
      {
        heading: 'Who can use each AI tool',
        paragraphs: [
          'For the tools people use themselves (suggested replies, AI brief, draft reply, translation, playground and Ask), choose Everyone, Owners and admins, or Nobody. The button disappears for people who can\'t use it, and the server refuses it too. Automatic AI such as auto-reply and insights keeps its own switches in Setup.',
        ],
      },
      {
        heading: 'Limits',
        paragraphs: [
          'Set a monthly AI limit for the whole workspace, a monthly limit for any single AI tool, and a daily limit per person. Limits are in AI credits (1 credit = 1,000 tokens) and count all AI, including use on your own AI key. Months and days follow India time.',
          'Choose what happens at a limit: stop the AI until it resets, or keep going and only alert. Owners and admins get a notification at 80% and at 100% of the monthly limit. When the AI stops, messages stay in the inbox for your team to answer.',
          `${BRAND.name} can also turn AI off for a workspace or set a monthly limit, for example for an unpaid account. You'll see this on the same screen with a note, but you can't change it.`,
          `AI runs on ${BRAND.name} AI and is paid from the AI wallet. Using your own OpenAI or Anthropic account instead (also needed for the voice agent) is available on request: contact support and we'll turn it on for your workspace.`,
        ],
      },
      {
        heading: 'The AI log',
        paragraphs: [
          'Every AI use gets one line in the AI log: when, which AI tool, who asked (or Automatic), the channel and chat, the model, the credits used, what was taken from the AI wallet, and whether it worked, failed or was blocked by a limit. Lines can never be changed or deleted, and they are kept for as long as the workspace exists.',
          'Filter the log and press Download CSV to check any charge. Downloads are recorded in the activity log. Messages themselves are never stored in the AI log, only counts.',
        ],
      },
    ],
    links: [{ label: 'Open AI Agents', href: '/agents' }, { label: 'Open the wallet', href: '/wallet' }],
  },
  {
    slug: 'reports',
    title: 'Reports for owners, managers and agents',
    category: 'Sales',
    summary: 'See leads, sales, spend and each teammate\'s work for any period, get AI advice on what to do next, and download every table as CSV.',
    sections: [
      {
        paragraphs: [
          'Open Reports in the menu and pick a period: today, the last 7, 30 or 90 days, this month, last month, or your own dates up to a year long. Every number compares with the same number of days just before. Days follow your own time zone.',
        ],
      },
      {
        heading: 'Business (owners and admins)',
        paragraphs: [
          'The lead funnel shows what the period\'s new leads turned into: replied to, in the pipeline (a deal was created) and won. Lead sources show where leads came from and the deals won from each. Ad campaigns put your Meta ad spend next to the leads and sales each campaign brought in, with the cost per lead and per sale. A lead counts for the first ad that brought it.',
          'Spend and return adds up Meta ads, WhatsApp message fees and AI for the period against the revenue won. Revenue counts deals in your workspace currency (Settings → Deals & currency); deals in other currencies are listed separately.',
        ],
      },
      {
        heading: 'Trends, lists and targets',
        paragraphs: [
          'The trend chart shows new leads, replies, deals won, revenue, ad spend or customer messages day by day (week by week for periods over two months).',
          'Click a number to see the exact contacts or deals behind it, with a link to each chat and a CSV download: funnel steps, a lead source, a campaign, deals won, untouched leads and overdue follow-ups (overall or for one teammate).',
          'Owners and admins press Targets to set monthly targets: new leads, deals won and revenue for the workspace, and deals won and revenue for each teammate. Progress shows under the numbers, scaled to the period you pick. Teammates see the workspace targets and their own. Changes are recorded in the activity log.',
        ],
      },
      {
        heading: 'AI business advisor (owners and admins)',
        paragraphs: [
          `Open the Advisor tab and press Write advice. ${BRAND.name} reads the period's leads, replies, team, lead sources, ad campaigns, templates, pipeline stages and wallets, works out what needs attention (leads with no reply, overdue follow-ups, a campaign that costs far more per lead, a template that loses replies, a stage where deals are lost) and what is working, and your AI explains the most important ones in plain words. Each tip shows the numbers behind it and a button to act on it.`,
          'Writing advice uses a few AI credits from the AI wallet (or your own AI key). If AI is not set up or the wallet is empty, you still get the quick checks from your numbers. AI never makes up numbers: it only uses what the reports show.',
          'Ask about your numbers answers questions in any language, Hinglish too, from the numbers behind the latest advice. Switch on Weekly advice to have it written every week for the last 7 days on the day and time you pick; owners and admins get a notification.',
        ],
      },
      {
        heading: 'Team (owners and admins)',
        paragraphs: [
          'Each teammate\'s new chats, replies, reply time against your reply target, untouched leads, overdue follow-ups, outcomes set, deals won and their value, conversion and WhatsApp calls. Click a column to sort. If you group teammates into teams in Settings → Teams & routing, each team\'s totals appear too.',
        ],
      },
      {
        heading: 'Compare (owners and admins)',
        paragraphs: [
          'Put the period you picked next to the period before it, the same dates last year or any dates you choose. The headline numbers, lead sources, ad campaigns and teammates are shown side by side with the change in percent, and each table downloads as CSV.',
        ],
      },
      {
        heading: 'Stages and cohorts (owners and admins)',
        paragraphs: [
          'Stage timing shows, for each pipeline stage, how many deals reached it, how many sit there now and their value, the typical days deals spend in it, how long the current ones have waited, and how many moved on, moved back, were won or were lost there. The slowest stage and the stage that loses the most deals are called out. Stage moves are recorded from the day this was switched on, so timing fills in as deals move.',
          'Cohorts group leads by the month they arrived and follow them: how many were replied to (and within a day), the typical hours to the first reply, how many reached the pipeline, how many were won within 30, 60 and 90 days, and the revenue they have brought so far.',
        ],
      },
      {
        heading: 'Saved reports and downloads',
        paragraphs: [
          'Saved keeps a tab with its period, comparison and cohort choice under a name, so you can open it again in one click. Owners and admins can share a saved report with the whole workspace; what each person sees inside still follows their role.',
          'Download → Excel saves every table on the open tab in one workbook, one sheet each, with the period on the first sheet. Download → PDF opens your browser’s print window without the menus; choose Save as PDF.',
        ],
      },
      {
        heading: 'Digests (owners and admins)',
        paragraphs: [
          'Digests send the numbers to your team every day, week or month at the time you choose: yesterday, the 7 days up to yesterday, or last month, each compared with the period before. A daily digest sent at noon or later covers today until the send time instead, so a second daily digest makes an evening report next to the morning one. Owners and admins get the business numbers, the team and anything that needs attention (an empty wallet, undelivered messages, failing automations); agents get only their own numbers.',
          'A digest can go out as a notification (also on phones where notifications are on), by email, and on WhatsApp. WhatsApp digests are sent from your own WhatsApp number to the numbers you list, with an approved template that has 1 or 2 variables, and use your message wallet like any template. Send now sends the last finished period straight away, and History shows every send and any problem.',
          'Reports for long periods read from a daily summary that is updated every hour, so they stay quick in busy workspaces.',
        ],
      },
      {
        heading: 'Health (owners and admins)',
        paragraphs: [
          'What is left in the message wallet and the AI wallet (top-up credits plus this month\'s plan credits), what was used in the period, the average per day over the last 30 days and about how many days the balance lasts. It turns orange when a wallet lasts less than a week.',
          'It also shows what can go wrong quietly: whether the WhatsApp number is connected and its quality rating, broadcast delivery with the most common failure reasons, messages WhatsApp didn\'t deliver by Meta error, failing automations and flows, incoming webhooks, Meta lead forms and outgoing webhooks with problems, and AI calls that failed or were stopped by a limit.',
        ],
      },
      {
        heading: 'My numbers (agents)',
        paragraphs: [
          'Agents see only their own numbers: overdue follow-ups, leads with no reply yet, open chats, reply time, and the outcomes and deals they closed. Tap a number to open the list behind it.',
        ],
      },
    ],
    links: [{ label: 'Open Reports', href: '/reports' }],
  },
  {
    slug: 'click-to-whatsapp-ads',
    title: 'Track click-to-WhatsApp ads',
    category: 'Leads and contacts',
    summary: 'See which Facebook and Instagram ads bring chats, leads and sales, and send results back to Meta.',
    sections: [
      {
        paragraphs: [
          `When someone taps a "Send WhatsApp message" ad and messages your connected number, ${BRAND.name} saves which ad it was. The contact shows the ad, and the Ads page adds up every ad.`,
        ],
      },
      {
        heading: 'Read the Ads report',
        steps: [
          'Open Ads in the menu.',
          'Pick 7, 30 or 90 days.',
          'For each ad, see clicks (chats opened), leads, how many converted, and the value of deals won after the click.',
        ],
        paragraphs: ['A lead counts as converted when you set its outcome to Converted or win a deal for it.'],
      },
      {
        heading: 'Send results back to Meta',
        steps: [
          'On the Ads page, an owner or admin clicks Connect to Meta. This uses your connected WhatsApp Business Account.',
          'Choose which outcomes mean a qualified lead, for example Interested.',
          'Keep Purchase on to send won deals with their value.',
          'Turn on Send conversions.',
        ],
        paragraphs: [
          'Meta then learns which chats became real customers and can show your ads to more people like them. Only chats from an ad in the last 28 days are sent, each once. If Meta asks for a permission, reconnect WhatsApp with the whatsapp_business_manage_events permission.',
        ],
      },
    ],
    links: [{ label: 'Open Ads', href: '/ads' }],
  },
  {
    slug: 'whatsapp-forms',
    title: 'WhatsApp forms',
    category: 'Leads and contacts',
    summary: 'Booking, lead and feedback forms customers fill in inside WhatsApp, with answers saved to the contact.',
    sections: [
      {
        heading: 'Make a form',
        steps: [
          'Open Forms in the menu and click New form.',
          'Add questions: short or long text, email, phone, number, date, dropdown, single choice, checkboxes or a consent tick.',
          'For each question, choose where the answer is saved: the contact name, email, or one of your fields.',
          'Write the chat message and button that carry the form, and choose what happens after someone submits (tag, lead outcome, thank-you reply).',
          'Check the phone preview, then click Publish. WhatsApp checks the form and it is ready in a few seconds.',
        ],
      },
      {
        heading: 'Send it',
        steps: ['Open a chat in the Inbox.', 'Click + in the message box, then WhatsApp form, and pick the form.'],
        paragraphs: [
          'Like any free-form message, a form can only be sent while the chat\'s 24-hour window is open.',
          'When the customer submits, the answers appear in the chat, on the contact and under the form\'s Responses tab, where you can download them as a CSV file.',
        ],
      },
      {
        heading: 'Changing a form',
        paragraphs: ['Edit and click Publish changes. Forms already sent keep working, and their answers are still read correctly.'],
      },
    ],
    links: [{ label: 'Open Forms', href: '/forms' }],
  },
  {
    slug: 'incoming-webhooks',
    title: 'Connect Pabbly, Zapier, Make, n8n or a website form',
    category: 'Automation',
    summary: `Send leads from any tool to ${BRAND.name} and greet them on WhatsApp automatically.`,
    sections: [
      {
        heading: 'Set it up once',
        steps: [
          'Open Integrations in the menu and click New webhook. Only owners and admins can do this.',
          'Copy the URL and paste it into your tool as a POST request with JSON (Pabbly: API by Pabbly; Zapier: Webhooks by Zapier; Make: HTTP; n8n: HTTP Request).',
          `Send one test from your tool. ${BRAND.name} shows every field it received.`,
          'Choose which field is the phone number (required), and optionally the name, email, your own fields and tags.',
          'To greet new leads, turn on Send a WhatsApp template, pick an approved template and fill its variables from the fields.',
          'Click Save. From now on every request creates or updates a contact.',
        ],
      },
      {
        heading: 'Good to know',
        paragraphs: [
          '10-digit numbers get the country code you set (91 for India). Numbers with + or a country code are used as they are.',
          'Recent requests shows what happened to each one, with the data received, for 30 days.',
          'Keep the URL private. If it leaks, click Make a new URL and update it in your tool.',
          'Templates sent this way are charged from the message wallet like any other template.',
        ],
      },
    ],
    links: [{ label: 'Open Integrations', href: '/connections' }],
  },
  {
    slug: 'chat-translation',
    title: 'Chat in any language with translation',
    category: 'Messaging',
    summary: 'Read customer messages in your language and reply in theirs, in any WhatsApp language.',
    sections: [
      {
        heading: 'Set your language',
        steps: [
          'Open Settings → Your profile → Chat translation and choose the language you read.',
          'Tick "Translate customer messages automatically" if you want every message translated as it arrives. Otherwise tap "Translate" under a message.',
        ],
      },
      {
        heading: 'Reply in the customer\'s language',
        steps: [
          'Type your reply in your own language.',
          'Tap the translate button (A文) next to the message box. The customer\'s language is shown first.',
          'Check the translation in the box, then send. Tap Undo on the notice to go back to your text.',
        ],
      },
      {
        heading: 'Good to know',
        paragraphs: [
          'Works for all of WhatsApp\'s languages, including Hindi, Bengali, Marathi, Tamil, Telugu, Gujarati, Kannada, Malayalam, Punjabi and Urdu, and mixed text like Hinglish.',
          'Translation uses your workspace\'s AI (AI Agents → Setup) and is charged like other AI features. A message is translated once per language and then kept.',
          'Voice notes are not translated. Templates must still be created in the customer\'s language in Templates.',
        ],
      },
    ],
    links: [{ label: 'Open your profile settings', href: '/settings?tab=profile' }],
  },
  {
    slug: 'mobile-app',
    title: `${BRAND.name} on your phone, with notifications`,
    category: 'Getting started',
    summary: `Install ${BRAND.name} like an app and get notified about chats, mentions and follow-ups.`,
    sections: [
      {
        heading: 'Android phones and computers',
        steps: [
          `Open ${BRAND.domain} in Chrome or Edge and sign in.`,
          `Tap Install on the banner, or open the browser menu and choose "Install ${BRAND.name}" or "Add to Home screen".`,
          `Open Settings → Your profile → ${BRAND.name} app and notifications, and tap Turn on. Allow notifications when asked.`,
          'Tap Send a test to check it works.',
        ],
      },
      {
        heading: 'iPhone and iPad',
        steps: [
          `Open ${BRAND.domain} in Safari and sign in.`,
          'Tap Share, then "Add to Home Screen".',
          `Open ${BRAND.name} from the new icon on your Home Screen (notifications only work from there).`,
          `Go to Settings → Your profile → ${BRAND.name} app and notifications and tap Turn on.`,
        ],
      },
      {
        heading: 'What you are notified about',
        paragraphs: [
          'A chat assigned to you, someone mentioning you, a follow-up that is due, and low wallet alerts. Tapping a notification opens the chat.',
          'New customer messages in chats assigned to you, unless you switch "New messages in my chats" off for that device. Several messages in one chat update a single notification.',
          `Each device is listed under Your devices, where you can remove it. Notifications also arrive when ${BRAND.name} is closed.`,
        ],
      },
    ],
    links: [{ label: 'Open your profile settings', href: '/settings?tab=profile' }],
  },
  {
    slug: 'website-chat',
    title: 'AI chat agent for your website',
    category: 'Automation',
    summary: 'Answer website visitors with AI and hand them to your team on WhatsApp.',
    sections: [
      {
        heading: 'Set it up',
        steps: [
          'Open Links & QR and scroll to Website chat agent.',
          'Turn on "Show the chat on my website", set the title, greeting and colour, and add your WhatsApp number.',
          'Choose when to ask for the visitor\'s name and WhatsApp number: when they need a person, at the start, or never.',
          'Click Save, copy the code and paste it before </body> on your website, or in your site builder\'s custom code section.',
        ],
      },
      {
        heading: 'How answers work',
        paragraphs: [
          'Answers come from your AI agent: the instructions and knowledge base in AI Agents → Setup. They are charged like WhatsApp AI replies.',
          'When a visitor asks for a person, wants to buy or book, or the AI can\'t answer, the chat asks for their WhatsApp number and offers to continue on WhatsApp.',
          'Turn AI answers off to use the chat only to collect numbers for your team.',
        ],
      },
      {
        heading: 'Good to know',
        paragraphs: [
          'Visitors who leave their number become contacts with lead source "Website chat", and the whole chat is saved as a note on the contact.',
          'Recent website chats are listed on the same page and kept for 90 days. Limit the chat to your own websites under "Only on these websites".',
          'Your team replies on WhatsApp, not inside the website chat.',
        ],
      },
    ],
    links: [{ label: 'Open Links & QR', href: '/links' }],
  },
  {
    slug: 'crm-sync',
    title: 'Sync contacts and chats to HubSpot, Zoho CRM or LeadSquared',
    category: 'Automation',
    summary: 'Add WhatsApp contacts to your CRM and save each chat as a note on the record.',
    sections: [
      {
        heading: 'Connect your CRM',
        steps: [
          'Open Integrations and find CRM sync. Only owners and admins can see it.',
          'HubSpot: create a private app with the contacts read and write scopes, then paste its access key.',
          'Zoho CRM: add a Self Client in the Zoho API console, generate a code with the scope ZohoCRM.modules.ALL, then paste the client ID, client secret and code within 10 minutes. Choose whether contacts go in as Leads or Contacts.',
          'LeadSquared: paste the API host, access key and secret key from Settings → API and Webhooks.',
          `Click Connect. ${BRAND.name} checks the keys with your CRM before saving them.`,
        ],
      },
      {
        heading: 'What gets synced',
        paragraphs: [
          `Every 10 minutes, contacts added or changed in ${BRAND.name} are sent to the CRM with their name, phone and email. They are matched by phone number, so an existing record is updated rather than duplicated.`,
          'New WhatsApp messages are saved as one note per contact each run, with the time and who sent each message. Templates show their name.',
          'Only contacts changed after connecting are sent. Click "Send existing contacts too" to send everyone, 40 contacts every 10 minutes.',
        ],
      },
      {
        heading: 'Good to know',
        paragraphs: [
          `Keys are stored encrypted and only the ${BRAND.name} server uses them. Disconnecting deletes them; records already in your CRM stay.`,
          'If the CRM stops accepting the keys, the error shows on the card. Connect again with new keys to resume.',
        ],
      },
    ],
    links: [{ label: 'Open Integrations', href: '/connections' }],
  },
  {
    slug: 'shopify-and-woocommerce',
    title: 'Shopify and WooCommerce orders and abandoned carts',
    category: 'Automation',
    summary: 'Confirm orders, share shipping and win back abandoned checkouts on WhatsApp.',
    sections: [
      {
        heading: 'Shopify',
        steps: [
          'Open Integrations and create a webhook, for example "My Shopify store".',
          'Under Connect a source, pick Shopify and click Use Shopify settings.',
          'Turn on the messages you want (Order placed, Order shipped, Order cancelled, Abandoned cart), pick an approved template for each, and Save.',
          'In Shopify admin, open Settings → Notifications → Webhooks. Create one webhook per event, format JSON, with your URL: Order creation, Order fulfillment, Order cancellation, Checkout creation and Checkout update.',
          'Click Send test in Shopify. It appears under Recent requests on the webhook page.',
        ],
      },
      {
        heading: 'WooCommerce',
        steps: [
          'Create a webhook in Integrations, pick WooCommerce under Connect a source and click Use WooCommerce settings.',
          'Pick templates for Order placed, Order shipped and Order cancelled, and Save.',
          'In WordPress, open WooCommerce → Settings → Advanced → Webhooks. Add one with topic Order created and one with Order updated, both pointing at your URL.',
        ],
      },
      {
        heading: 'Abandoned carts',
        paragraphs: [
          `When a Shopify customer enters a phone number at checkout and doesn't order, ${BRAND.name} waits the time you choose (30 minutes to a day) and sends your reminder once. If they order first, nothing is sent.`,
          'The webhook page shows carts, reminders sent and how many ordered after the reminder. Use the "Checkout link" variable in your template, ideally as a button.',
        ],
      },
      {
        heading: 'Good to know',
        paragraphs: [
          'Customers become contacts with their phone, name and email. Each message goes once per order, and orders more than 2 days old get no order-placed message, so connecting a store doesn\'t message past customers.',
          'Shiprocket and Shipway updates for these orders find the customer by order number, so their phone isn\'t needed again.',
          'Messages are WhatsApp templates, charged from the message wallet.',
        ],
      },
    ],
    links: [{ label: 'Open Integrations', href: '/connections' }],
  },
  {
    slug: 'shipping-updates',
    title: 'Shipping updates from Shiprocket and Shipway',
    category: 'Automation',
    summary: 'Tell customers on WhatsApp when their order ships, is out for delivery and is delivered.',
    sections: [
      {
        heading: 'Shiprocket',
        steps: [
          'Open Integrations and create a webhook, for example "Shiprocket updates".',
          'Under Connect a source, pick Shiprocket and click Use Shiprocket settings.',
          'In Shiprocket, open Settings → API → Webhooks, paste the URL, turn it on and save.',
          `Create an API user in Shiprocket (Settings → API → Configure) and connect it here, so ${BRAND.name} can find each customer's phone number.`,
          'In step 3, turn on the stages you want (Shipped, Out for delivery, Delivered, Delivery failed), pick an approved template for each and Save.',
        ],
      },
      {
        heading: 'Shipway and other courier tools',
        steps: [
          'Create a webhook, pick Shipway under Connect a source and click Use shipping settings.',
          'Add the URL as the order status webhook in your tool and trigger one update.',
          'Choose the status, AWB, order number and phone fields, pick templates per stage and Save.',
        ],
      },
      {
        heading: 'Good to know',
        paragraphs: [
          'Each stage is messaged once per shipment, even if the courier sends the same status many times. Template variables can include the order number, AWB, courier, status, expected delivery and tracking link.',
          'Recent shipments on the webhook page shows what was sent. Messages are templates, charged from the message wallet.',
        ],
      },
    ],
    links: [{ label: 'Open Integrations', href: '/connections' }],
  },
  {
    slug: 'booking-reminders',
    title: 'Booking confirmations and reminders (Calendly)',
    category: 'Automation',
    summary: 'Confirm Calendly or form bookings on WhatsApp and remind people before they start.',
    sections: [
      {
        heading: 'Connect Calendly',
        steps: [
          'Open Integrations and create a webhook, for example "Calendly bookings".',
          'Under Connect a source, pick Calendly, paste a personal access token from Calendly (Integrations → API and webhooks) and click Connect. It is used once and not kept.',
          'Make a test booking. It appears under Send a test with the fields already matched.',
        ],
        paragraphs: ['Calendly webhooks need a paid Calendly plan. On the free plan, use Pabbly or Zapier with the trigger "Calendly → Invitee created".'],
      },
      {
        heading: 'Confirmation and reminders',
        steps: [
          'Turn on Send a WhatsApp template for an instant confirmation. Variables can use the booking date and time, title and meeting link.',
          'Under These are bookings, click Add a reminder, pick when (for example 1 day before and 1 hour before) and an approved template.',
          'Save. Upcoming bookings shows each booking and its reminders.',
        ],
        paragraphs: [
          'Times are shown in the time zone you choose (India by default). A cancelled booking stops its reminders, and a rescheduled one gets new reminders for the new time.',
          'Reminders are templates, charged from the message wallet like any other template.',
        ],
      },
    ],
    links: [{ label: 'Open Integrations', href: '/connections' }],
  },
  {
    slug: 'google-sheets-and-facebook-leads',
    title: 'Google Sheets and Facebook Lead Ads',
    category: 'Automation',
    summary: 'Turn new sheet rows, Google Forms responses and Facebook and Instagram lead form submissions into WhatsApp leads.',
    sections: [
      {
        heading: 'Google Sheets (and Google Forms)',
        steps: [
          'Open Integrations and create a webhook, for example "Google Sheet leads".',
          'Under Connect a source, pick Google Sheets, type the tab name if it isn\'t the first one, and click Copy the script.',
          'In your sheet, open Extensions → Apps Script, paste the script, Save, then run "setup" once and allow access.',
          'Add a test row, then match the fields and save. New rows are sent every minute.',
        ],
      },
      {
        heading: 'Facebook and Instagram Lead Ads',
        steps: [
          `Connect your Facebook Page in Settings → Messenger. Its access needs leads_retrieval and pages_manage_ads (Meta lists a Page's lead forms only with both) as well as the Messenger ones. Use a system user access from Meta Business Settings (System users → Generate token, with the Page assigned): it never expires, and ${BRAND.name} picks the Page's own access from it.`,
          'Open Integrations → Facebook and Instagram lead forms and click Turn on lead forms. Your Page\'s forms are listed and new leads arrive the moment someone submits a form; anything Facebook fails to send is picked up within 15 minutes.',
          'Open a form to add tags, copy answers into your contact fields and, if you like, greet each new lead with an approved WhatsApp template. Every answer is also saved as a note on the contact.',
          'Click Import past leads to bring in the last 90 days (Facebook keeps leads that long). Imported leads are never greeted.',
          'To get every lead in your own system too, create an API connection in Settings → API and subscribe a webhook to the lead.created event.',
        ],
      },
    ],
    links: [{ label: 'Open Integrations', href: '/connections' }],
  },
  {
    slug: 'lead-tracking',
    title: 'Track leads: outcome, follow-ups and history',
    category: 'Leads and contacts',
    summary: 'See where every lead stands and never miss a follow-up.',
    sections: [
      {
        heading: 'Outcome (disposition)',
        paragraphs: ['Set each lead\'s outcome, such as Interested, Call back or Converted, from the inbox or the contact page. Edit the list in Settings → Fields & tags. Closed outcomes clear any planned follow-up.'],
      },
      {
        heading: 'Touched and untouched',
        paragraphs: ['A lead is touched once a teammate replies, adds a note or sets an outcome or follow-up. Filter Contacts by Untouched to find leads nobody has handled.'],
      },
      {
        heading: 'Next follow-up',
        paragraphs: ['Set a date and time with a short note. When it\'s due, the assigned agent gets a notification. Filter Contacts by overdue, later today or upcoming follow-ups.'],
      },
      {
        heading: 'History',
        paragraphs: ['Every lead has a timeline: where it came from, outcome and follow-up changes, notes, tags, assignments and the first reply.'],
      },
    ],
    links: [{ label: 'Open Contacts', href: '/contacts' }],
  },
  {
    slug: 'segments-and-companies',
    title: 'Saved segments and companies',
    category: 'Leads and contacts',
    summary: 'Save filters you use often and group contacts by company.',
    sections: [
      {
        heading: 'Saved segments',
        steps: ['On Contacts, set filters such as Untouched + Interested or Budget at least ₹40,00,000.', 'Open Segments, name it and save. Share it with your team or keep it to yourself.', 'Apply it any time, or pick it as a broadcast audience.'],
      },
      {
        heading: 'Companies',
        paragraphs: ['Contacts join a company automatically from their Company field. The Companies page lists each company with its contacts, website, industry, city and your own company fields.'],
      },
    ],
    links: [
      { label: 'Open Contacts', href: '/contacts' },
      { label: 'Open Companies', href: '/companies' },
    ],
  },
  {
    slug: 'inbox',
    title: 'Work in the shared inbox',
    category: 'Messaging',
    summary: 'Assign chats, mention teammates, pin and save views.',
    sections: [
      {
        paragraphs: [
          'Filter chats by Mine, Unassigned, Pinned or Mentions, and save the filters you use as views.',
          'Pin important chats to keep them on top. Type @ in a note to mention a teammate; they get a notification.',
          'The panel next to the chat shows the lead\'s outcome, follow-up, details, tags, notes and history.',
        ],
      },
    ],
    links: [{ label: 'Open Inbox', href: '/inbox' }],
  },
  {
    slug: 'pipelines',
    title: 'Pipelines and deals',
    category: 'Sales',
    summary: 'Track each sale and its value through your stages.',
    sections: [
      {
        steps: ['Open Pipelines. Create a pipeline with your stages, or use the one from your starter pack.', 'Add a deal for a contact with its value, stage, owner and expected close date, plus your own deal fields.', 'Drag deals between stages and mark them won or lost.'],
      },
    ],
    links: [{ label: 'Open Pipelines', href: '/pipelines' }],
  },
  {
    slug: 'products',
    title: 'Products and services',
    category: 'Sales',
    summary: 'Keep one list of what you sell, with prices, photos and brochures, and send any of it in a chat.',
    sections: [
      {
        steps: [
          'Open Products. Owners and admins press Add product, or Import to bring in a CSV or Excel file (download the sample to see the layout).',
          'Give each product a name and a price: a fixed price, a range (for example ₹40 – ₹65 per sq ft) or price on request. Add the unit, minimum order, GST / tax % and HSN / SAC code, specifications, photos, a brochure PDF and a link if you like.',
          'In a chat, press + → Product, pick it, check the message and send. The main photo goes with the name, price, minimum order, details and link; the paper icon sends the brochure instead.',
        ],
      },
      {
        heading: 'Importing again',
        paragraphs: [
          'A row whose code (SKU) is already in your list updates that product, so you can change prices in your spreadsheet and import it again. Columns are matched by their heading (Name, SKU, Price, MRP, MOQ, GST, HSN and so on); headings like "Spec: Size" become specifications. A price such as 40-65 becomes a range and "On request" becomes price on request.',
          'Hidden products stay in the list but can\'t be sent from the inbox. Agents can see and send products; only owners and admins can change the list.',
        ],
      },
    ],
    links: [{ label: 'Open Products', href: '/products' }],
  },
  {
    slug: 'quotations',
    title: 'Quotations',
    category: 'Sales',
    summary: 'Build a quotation from your products, send it on WhatsApp as a PDF, and let the customer accept it from a link.',
    sections: [
      {
        steps: [
          'Owners and admins: open Quotations → Quotation settings once and add your business name, address, GSTIN, phone, the number prefix, how many days a quotation is valid, and your usual terms.',
          'Press New quotation (or + → Quotation in a chat). Pick the customer and, if there is one, their deal. Add items from your products or type your own lines, with quantity, rate, discount % and GST %. Add an extra discount or delivery charges if needed.',
          'Pick how tax is shown: one GST line per rate, CGST + SGST for a customer in your state, or IGST for another state. Press Send on WhatsApp.',
        ],
      },
      {
        heading: 'What the customer gets',
        paragraphs: [
          'A PDF of the quotation with a short message and a link. The link opens the quotation on any phone, where they can download it, accept it with their name, or decline it and say what they\'d like changed. You get a notification when they open it and when they answer, and an accepted quotation marks its deal won with the quotation\'s total.',
          'If the customer wrote to you more than 24 hours ago, WhatsApp may not accept the PDF. The quotation still gets its number: copy the link and send it after reopening the chat with a template.',
        ],
      },
      {
        heading: 'Changes, reminders and expiry',
        paragraphs: [
          'A sent quotation can\'t be edited. Press Revise to make version 2 with the same number; sending it replaces the old one. Duplicate starts a fresh quotation with the same items. If there is no answer after the reminder days you set, whoever sent it gets a reminder, and after the valid-until date it shows as expired.',
          'The Quotations page shows how many were sent, how many are waiting, your win rate and the value accepted.',
        ],
      },
    ],
    links: [{ label: 'Open Quotations', href: '/quotes' }],
  },
  {
    slug: 'team-and-roles',
    title: 'Team, roles and auto-assign',
    category: 'Team and account',
    summary: 'Invite teammates, choose what they can do and share chats fairly.',
    sections: [
      {
        heading: 'Roles',
        paragraphs: ['Owner and admins manage settings, billing and fields. Agents handle chats and contacts. Viewers can look but not change anything.'],
      },
      {
        heading: 'Invite',
        steps: ['Go to Settings → Team members and invite by email with a role.', 'They sign up from the invite link and join your workspace.'],
      },
      {
        heading: 'Teams and auto-assign',
        paragraphs: [
          'In Settings → Teams & routing, create teams and turn on auto-assign. New chats go to agents in turn, optionally only to those online.',
          'Tick "Give new leads an owner" and leads from Meta lead forms, webhooks, links and new chats also get a lead owner from the same rotation, even when nobody is online. The owner gets a notification, and a later chat from that lead goes to them. Owners and admins can change the lead owner on any contact; agents can take a lead that has no owner or hand back their own. On Contacts, filter by lead owner (for example My leads).',
        ],
      },
    ],
    links: [
      { label: 'Open Team members', href: '/settings?tab=members' },
      { label: 'Open Teams & routing', href: '/settings?tab=routing' },
    ],
  },
  {
    slug: 'wallets',
    title: 'Wallets and charges',
    category: 'Team and account',
    summary: 'How the message wallet and AI wallet work.',
    sections: [
      {
        heading: 'Message wallet',
        paragraphs: [`Meta charges your WhatsApp Business account for each template message. ${BRAND.name} takes a small fee on top for each delivered template, from the message wallet.`],
      },
      {
        heading: 'AI wallet',
        paragraphs: [`Pays for ${BRAND.name} AI. 1 credit = 1,000 tokens. Your plan may include monthly credits, used before the wallet.`],
      },
      {
        heading: 'Usage colours',
        paragraphs: ['The usage bar turns yellow at 70% used, orange at 80%, amber at 90% and red at 100%, when that service pauses until you recharge. The minimum recharge is ₹500.'],
      },
    ],
    links: [{ label: 'Open Wallet', href: '/wallet' }],
  },
];

export function findArticle(slug: string): HelpArticle | undefined {
  return HELP_ARTICLES.find((a) => a.slug === slug);
}

/** Articles whose title, summary or text contain every word of the query. */
export function searchArticles(query: string): HelpArticle[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return HELP_ARTICLES;
  return HELP_ARTICLES.filter((a) => {
    const text = [a.title, a.summary, ...a.sections.flatMap((s) => [s.heading ?? '', ...(s.paragraphs ?? []), ...(s.steps ?? [])])]
      .join(' ')
      .toLowerCase();
    return words.every((w) => text.includes(w));
  });
}

const STOP_WORDS = new Set(
  'a an and are can do does for from how i in is it my of on or the to what when where which who why will with you your me we our this that be get set up use using add new create make want need please'.split(' '),
);

/** Full text of an article, for search and for the help assistant. */
export function articleText(a: HelpArticle): string {
  return [
    a.title,
    a.summary,
    ...a.sections.flatMap((s) => [s.heading ?? '', ...(s.paragraphs ?? []), ...(s.steps ?? []).map((st, i) => `${i + 1}. ${st}`)]),
  ]
    .filter(Boolean)
    .join('\n');
}

/** The articles most related to a free-text question, best first (any word counts; title words count more). */
export function rankArticles(question: string, limit = 4): HelpArticle[] {
  const words = [...new Set(question.toLowerCase().match(/[a-z0-9₹]+/g) ?? [])].filter((w) => w.length > 1 && !STOP_WORDS.has(w));
  if (words.length === 0) return [];
  const scored = HELP_ARTICLES.map((a) => {
    const title = `${a.title} ${a.summary}`.toLowerCase();
    const body = articleText(a).toLowerCase();
    let score = 0;
    for (const w of words) {
      const stem = w.length > 4 ? w.replace(/(ing|es|s|ed)$/, '') : w;
      if (title.includes(stem)) score += 3;
      else if (body.includes(stem)) score += 1;
    }
    return { a, score };
  });
  return scored
    .filter((s) => s.score > 0)
    .sort((x, y) => y.score - x.score)
    .slice(0, limit)
    .map((s) => s.a);
}
