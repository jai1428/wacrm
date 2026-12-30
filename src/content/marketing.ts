import { BRAND } from '@/lib/brand'
/**
 * Marketing site content: product pages, solution pages and shared FAQs.
 *
 * Everything here describes what Metawox does today. Keep claims factual:
 * no customer counts, percentages or integrations we do not ship.
 * Headings are written for search: one H1 per page that names the main
 * search phrase, H2s for related phrases, H3s for questions people ask.
 */

export const SITE_URL = BRAND.url;
export const SITE_NAME = BRAND.name;
export const COMPANY_NAME = BRAND.company;
export const DEMO_WHATSAPP = "918368140344";
export const DEMO_WHATSAPP_DISPLAY = "+91 83681 40344";
export const DEMO_URL = `https://wa.me/${DEMO_WHATSAPP}?text=${encodeURIComponent(
  `Hi, I'd like a demo of ${BRAND.name}.`,
)}`;

export type Faq = { q: string; a: string };

export type ContentSection = {
  /** H2 */
  heading: string;
  body: string;
  /** Rendered as a list; each item's text before ":" becomes an H3-style label. */
  points: { title: string; body: string }[];
};

export type MarketingPage = {
  slug: string;
  /** Short label for menus and cards. */
  navLabel: string;
  navBlurb: string;
  /** <title> without the brand suffix. */
  seoTitle: string;
  seoDescription: string;
  /** The page H1. */
  h1: string;
  /** Answer-first opening paragraph, written so search and AI engines can quote it. */
  intro: string;
  sections: ContentSection[];
  faqs: Faq[];
  /** Slugs of product pages to link to from this page. */
  related: string[];
};

export type SolutionPage = MarketingPage & { group: "industry" | "team" };

/* ------------------------------------------------------------------ */
/* Product pages: /features/[slug]                                     */
/* ------------------------------------------------------------------ */

export const PRODUCT_PAGES: MarketingPage[] = [
  {
    slug: "shared-inbox",
    navLabel: "Shared team inbox",
    navBlurb: "One WhatsApp number, answered by your whole team",
    seoTitle: "WhatsApp Shared Team Inbox for Multiple Agents",
    seoDescription:
      `Let your whole team reply from one WhatsApp Business number. Assign chats, add internal notes and track status in ${BRAND.name}'s shared WhatsApp inbox.`,
    h1: "WhatsApp shared team inbox for multiple agents",
    intro:
      `${BRAND.name}'s shared inbox lets several team members answer customers from one WhatsApp Business number. Every chat is in one place, can be assigned to a person, and keeps its full history, notes and status.`,
    sections: [
      {
        heading: "Answer WhatsApp as a team, from one number",
        body: `Stop passing one phone around or forwarding chats between staff. Everyone signs in to ${BRAND.name} from their own laptop or phone and works from the same inbox.`,
        points: [
          { title: "Chat assignment", body: "Assign each conversation to the teammate who owns it, so customers never get two different answers." },
          { title: "Conversation status", body: "Mark chats as open or closed and filter the inbox to see what still needs a reply." },
          { title: "Internal notes", body: "Leave notes on a chat for your team. Customers never see them." },
        ],
      },
      {
        heading: "Reply faster with quick replies and AI drafts",
        body: "Common answers are a click away, and the AI agent can draft a reply your teammate checks before sending.",
        points: [
          { title: "Quick replies", body: "Save answers to the questions you get every day, such as timings, prices and payment details." },
          { title: "Approved templates", body: "Restart a conversation after 24 hours with a Meta-approved template." },
          { title: "AI-drafted replies", body: "Generate a reply in one click and edit it before it goes out." },
        ],
      },
      {
        heading: "See every customer's full context",
        body: "Each chat sits next to the customer's contact details, tags, notes and deals, so whoever picks it up knows the history.",
        points: [
          { title: "Contact panel", body: "Phone number, tags, custom fields and notes beside the conversation." },
          { title: "Linked deals", body: "See which deal a chat belongs to and move it forward without leaving the inbox." },
          { title: "Media and documents", body: "Photos, voice notes and documents customers send stay with the chat." },
        ],
      },
    ],
    faqs: [
      {
        q: "Can multiple people use one WhatsApp Business number?",
        a: `Yes. With the WhatsApp Business Platform and ${BRAND.name}, any number of team members can reply from one number. Each person signs in to ${BRAND.name} with their own login.`,
      },
      {
        q: "Do customers see which agent replied?",
        a: `No. Customers see your business name and number. Agent names, assignment and notes are only visible inside ${BRAND.name}.`,
      },
      {
        q: "Can I use the shared inbox on my phone?",
        a: `Yes. ${BRAND.name} works in a mobile browser and can be added to your phone's home screen like an app.`,
      },
    ],
    related: ["broadcasts", "ai-agent", "sales-crm"],
  },
  {
    slug: "broadcasts",
    navLabel: "Broadcasts and templates",
    navBlurb: "Bulk WhatsApp messages with delivery and read tracking",
    seoTitle: "WhatsApp Broadcast Software for Bulk Messaging",
    seoDescription:
      "Send WhatsApp broadcasts to thousands of opted-in customers with Meta-approved templates, personal variables and per-person delivery and read tracking.",
    h1: "WhatsApp broadcasts and bulk messaging with approved templates",
    intro:
      `${BRAND.name} sends WhatsApp broadcasts to your opted-in contacts using Meta-approved message templates. Each message can be personalised, and you see who received and read it.`,
    sections: [
      {
        heading: "Send WhatsApp broadcasts to the right customers",
        body: `Pick an approved template, choose who should get it, and send. ${BRAND.name} handles sending in the background and records the result for every person.`,
        points: [
          { title: "Audience by tags", body: "Send to all contacts, to contacts with certain tags, or exclude tags you choose." },
          { title: "Personal variables", body: "Fill each customer's name or other details into the template automatically." },
          { title: "Images and documents", body: "Use templates with an image or document header, such as a brochure or offer poster." },
        ],
      },
      {
        heading: "Create and manage WhatsApp message templates",
        body: `Templates are required by Meta for messages you start. Create them in ${BRAND.name}, submit them for approval and sync their status.`,
        points: [
          { title: "Template builder", body: "Write the body, header, footer and buttons, with sample values for Meta's review." },
          { title: "Sync from Meta", body: "Pull in templates approved elsewhere and keep their status up to date." },
          { title: "Marketing, utility and authentication", body: "Choose the right category so Meta approves and prices the template correctly." },
        ],
      },
      {
        heading: "Track delivery, reads and replies",
        body: "Every broadcast has a report showing sent, delivered, read and replied, plus the reason when a message fails.",
        points: [
          { title: "Per-person status", body: "See exactly who received and read your message." },
          { title: "Failure reasons", body: "Meta's error is shown in plain words, so you know what to fix." },
          { title: "Retry failed sends", body: "Send again to the people who did not receive it the first time." },
        ],
      },
    ],
    faqs: [
      {
        q: "Is bulk WhatsApp messaging allowed?",
        a: `Yes, through the official WhatsApp Business Platform, to people who have agreed to hear from you, using Meta-approved templates. ${BRAND.name} uses this official route.`,
      },
      {
        q: "How much does a WhatsApp broadcast cost?",
        a: `Meta charges per delivered template message, based on its category and the recipient's country, and bills your own WhatsApp Business account. ${BRAND.name} adds a platform fee of 10% of Meta's rate on each template message, paid from your ${BRAND.name} message wallet. You see both before you send.`,
      },
      {
        q: "Why was my template rejected?",
        a: `Meta rejects templates that break its policies or use the wrong category. ${BRAND.name} shows Meta's reason so you can edit and resubmit.`,
      },
    ],
    related: ["shared-inbox", "automations", "sales-crm"],
  },
  {
    slug: "automations",
    navLabel: "Automations and chat flows",
    navBlurb: "No-code WhatsApp workflows and step-by-step flows",
    seoTitle: "WhatsApp Automation and No-Code Chat Flows",
    seoDescription:
      `Automate WhatsApp follow-ups, greetings and lead capture with ${BRAND.name}'s no-code automations and chat flows. Trigger on messages, keywords, new contacts or a schedule.`,
    h1: "WhatsApp automation and chat flows, without code",
    intro:
      `${BRAND.name} automations run actions for you when something happens on WhatsApp, such as a new message, a keyword or a new contact. Chat flows guide customers through questions step by step and collect their details.`,
    sections: [
      {
        heading: "Automate WhatsApp follow-ups and routine replies",
        body: "Build automations in a visual builder. Choose a trigger, add conditions and waits, and pick what should happen.",
        points: [
          { title: "Triggers", body: "Start on an incoming message, a keyword, a new contact or a schedule." },
          { title: "Conditions and waits", body: "Branch on tags or fields, and wait hours or days before the next step." },
          { title: "Actions", body: "Send a message or template, add tags, update fields or call a webhook." },
        ],
      },
      {
        heading: "Build WhatsApp chat flows that collect details",
        body: "Flows ask customers questions one step at a time and save the answers to their contact record.",
        points: [
          { title: "Lead capture", body: "Collect name, city, budget or course interest before a person takes over." },
          { title: "Routing", body: "Send customers down different paths based on what they choose." },
          { title: "Saved answers", body: "Answers are stored in custom fields you can filter and broadcast to later." },
        ],
      },
      {
        heading: "Keep every lead moving",
        body: "Automations make sure no enquiry is left without a next step, even when your team is busy.",
        points: [
          { title: "Welcome messages", body: "Greet first-time customers instantly." },
          { title: "Reminders", body: "Remind customers about appointments, payments or site visits." },
          { title: "Re-engagement", body: "Follow up with leads who went quiet after a few days." },
        ],
      },
    ],
    faqs: [
      {
        q: "Do I need to code to automate WhatsApp?",
        a: "No. Automations and chat flows are built with forms and a visual builder. Developers can add webhooks if they want to connect other systems.",
      },
      {
        q: "What is the difference between an automation and a flow?",
        a: "An automation runs actions in the background when something happens. A flow is a guided conversation the customer steps through.",
      },
    ],
    related: ["ai-agent", "broadcasts", "developer-api"],
  },
  {
    slug: "ai-agent",
    navLabel: "AI agent",
    navBlurb: "AI replies from your own knowledge base",
    seoTitle: "AI Agent for WhatsApp Business: AI Replies and Chatbot",
    seoDescription:
      `${BRAND.name}'s AI agent drafts WhatsApp replies or answers customers from your own FAQs and policies, with a reply cap per chat and clean handoff to your team.`,
    h1: "AI agent for WhatsApp that answers from your knowledge base",
    intro:
      `The ${BRAND.name} AI agent answers customer questions on WhatsApp using your own FAQs, policies and price lists, or drafts replies for your team to check. It hands the chat to a person when needed. Pay for it by the tokens it uses from your ${BRAND.name} AI wallet, or run it on your own OpenAI or Anthropic key.`,
    sections: [
      {
        heading: "Answer WhatsApp questions with AI, day and night",
        body: "Turn on auto-reply and the AI agent responds to customers within the limits you set.",
        points: [
          { title: "Knowledge base", body: "Add FAQs, policies and product information. The AI answers from this content." },
          { title: "Reply cap per chat", body: "Limit how many times the AI replies in a conversation before a person steps in." },
          { title: "Human handoff", body: "When a customer needs a person, the AI stops and your team takes over." },
        ],
      },
      {
        heading: "AI-drafted replies for your team",
        body: "Prefer a person to send every message? Use AI drafts in the inbox instead of auto-reply.",
        points: [
          { title: "One-click drafts", body: "Generate a reply from the conversation and the knowledge base." },
          { title: "Edit before sending", body: "Your teammate changes anything before the message goes out." },
          { title: "Consistent answers", body: "Everyone replies from the same source of truth." },
        ],
      },
      {
        heading: "Two ways to pay for AI",
        body: "Pay for what each reply actually uses, counted in tokens like every major AI provider does, or connect your own key and pay your AI provider directly.",
        points: [
          { title: "Pay by tokens, not per reply", body: "1 credit = 1,000 tokens. A short answer uses fewer credits than a long one, and every reply shows its exact token count." },
          { title: "Alerts before you run out", body: "A usage bar turns yellow at 70%, orange at 80% and amber at 90%, when you and your admins get an alert. At 100% AI pauses, so there are no surprise bills." },
          { title: "Or bring your own key", body: "Use your OpenAI or Anthropic key, stored encrypted, and pay your provider directly." },
          { title: "Separate from messages", body: "AI has its own wallet, apart from your WhatsApp message wallet, so each cost is clear." },
        ],
      },
    ],
    faqs: [
      {
        q: "Can AI reply to WhatsApp messages automatically?",
        a: `Yes. With auto-reply on, the ${BRAND.name} AI agent answers from your knowledge base, up to the reply limit you set, and hands over to your team when needed.`,
      },
      {
        q: "Will the AI make things up?",
        a: "The AI is instructed to answer from your knowledge base. Keep it complete and up to date, use the reply cap, and review AI conversations regularly.",
      },
      {
        q: `Which AI models does ${BRAND.name} support?`,
        a: `${BRAND.name} AI, paid from your AI wallet, or OpenAI and Anthropic models through your own API key.`,
      },
      {
        q: "How are AI tokens counted?",
        a: "A token is a small piece of text; 1,000 tokens is about 750 English words. Each AI reply counts the tokens it reads (your instructions, the matching parts of your knowledge base and the recent chat) plus the tokens it writes. Credits used = total tokens ÷ 1,000, so a reply that reads 1,400 tokens and writes 100 uses 1.5 credits.",
      },
    ],
    related: ["shared-inbox", "automations", "developer-api"],
  },
  {
    slug: "sales-crm",
    navLabel: "Sales CRM and pipelines",
    navBlurb: "Track WhatsApp leads from enquiry to paid",
    seoTitle: "WhatsApp CRM with Sales Pipelines and Deals",
    seoDescription:
      `Turn WhatsApp chats into deals. ${BRAND.name}'s WhatsApp CRM gives you Kanban sales pipelines, contacts, tags, custom fields and a live dashboard.`,
    h1: "WhatsApp CRM with sales pipelines and deals",
    intro:
      `${BRAND.name} is a WhatsApp CRM: every chat is linked to a contact, and every enquiry can become a deal on a sales pipeline. Your team sees which leads are new, in progress or won, with the conversation attached.`,
    sections: [
      {
        heading: "Manage WhatsApp leads in a sales pipeline",
        body: "Drag deals through stages you define, from new enquiry to paid.",
        points: [
          { title: "Kanban pipelines", body: "Create one or more pipelines with your own stages." },
          { title: "Deal value", body: "Track the value of each deal in your currency." },
          { title: "Chat on the deal", body: "Open the WhatsApp conversation right from the deal." },
        ],
      },
      {
        heading: "Keep customer data organised",
        body: "Contacts are created from WhatsApp automatically and enriched by your team.",
        points: [
          { title: "Tags and custom fields", body: "Segment customers by interest, location, budget or anything you need." },
          { title: "CSV import", body: "Bring in existing customers, with duplicates removed." },
          { title: "Notes and history", body: "Every note and message stays on the contact." },
        ],
      },
      {
        heading: "See how your team is doing",
        body: "The live dashboard shows response times, daily chat volume, pipeline value and team activity.",
        points: [
          { title: "Response times", body: "Know how quickly customers get an answer." },
          { title: "Pipeline value", body: "See the value of open deals at a glance." },
          { title: "Activity feed", body: "Follow what is happening across chats, deals and automations." },
        ],
      },
    ],
    faqs: [
      {
        q: "What is a WhatsApp CRM?",
        a: "A WhatsApp CRM connects WhatsApp conversations to customer records, deals and team workflows, so businesses can manage sales and support on WhatsApp instead of a phone and a spreadsheet.",
      },
      {
        q: "Can I import my existing contacts?",
        a: `Yes. Import contacts from a CSV file. ${BRAND.name} removes duplicates on import.`,
      },
    ],
    related: ["shared-inbox", "broadcasts", "automations"],
  },
  {
    slug: "developer-api",
    navLabel: "Developer API",
    navBlurb: "REST API, webhooks and an MCP server",
    seoTitle: "WhatsApp CRM API, Webhooks and MCP Server",
    seoDescription:
      `Build on ${BRAND.name} with a public REST API, scoped API keys, outgoing webhooks and an MCP server for AI assistants like Claude.`,
    h1: "WhatsApp CRM API, webhooks and MCP server for developers",
    intro:
      `${BRAND.name} includes a public REST API with scoped, revocable API keys, outgoing webhooks for events, and an MCP server that lets AI assistants work with your CRM.`,
    sections: [
      {
        heading: "Public REST API",
        body: `Read and update your CRM data from your own systems. The developer portal at ${BRAND.domain}/developers has every call with examples.`,
        points: [
          { title: "Scoped API keys", body: "Create keys with only the permissions each integration needs, and revoke them any time." },
          { title: "Messages, contacts and broadcasts", body: "Send WhatsApp messages and templates, keep contacts in step and launch broadcasts from your own systems." },
          { title: "Account-scoped", body: "Every key belongs to one business and sees only its data." },
        ],
      },
      {
        heading: "Webhooks for real-time events",
        body: "Send events to your own systems as they happen, and verify them with signatures.",
        points: [
          { title: "Event webhooks", body: "Get new messages, delivery updates and new conversations as they happen." },
          { title: "Signed requests", body: `Check that each request really came from ${BRAND.name}.` },
          { title: "Your stack", body: `Connect ${BRAND.name} to your ERP, billing or internal tools.` },
        ],
      },
      {
        heading: "MCP server for AI assistants",
        body: "Let AI assistants that support the Model Context Protocol, such as Claude, read your CRM, with writes only if you allow them.",
        points: [
          { title: "Read-only by default", body: "Assistants can look things up without changing data." },
          { title: "Opt-in writes", body: "Allow specific actions when you are ready." },
          { title: "Works with your API key", body: "Uses the same scoped keys as the REST API." },
        ],
      },
    ],
    faqs: [
      {
        q: `Does ${BRAND.name} have an API?`,
        a: `Yes. ${BRAND.name} has a public REST API with scoped API keys, plus outgoing webhooks and an MCP server.`,
      },
      {
        q: "What is an MCP server?",
        a: `The Model Context Protocol is an open standard that lets AI assistants use tools and data. ${BRAND.name}'s MCP server lets assistants like Claude work with your CRM.`,
      },
    ],
    related: ["automations", "ai-agent", "sales-crm"],
  },
];

/* ------------------------------------------------------------------ */
/* Solution pages: /solutions/[slug]                                   */
/* ------------------------------------------------------------------ */

export const SOLUTION_PAGES: SolutionPage[] = [
  {
    slug: "retail-ecommerce",
    group: "industry",
    navLabel: "Retail and D2C",
    navBlurb: "Orders, offers and support on WhatsApp",
    seoTitle: "WhatsApp CRM for Retail, Ecommerce and D2C Brands",
    seoDescription:
      `Handle order questions, send offers and answer delivery and return FAQs on WhatsApp with ${BRAND.name}'s shared inbox, broadcasts and AI agent.`,
    h1: "WhatsApp CRM for retail, ecommerce and D2C brands",
    intro:
      `Retail and D2C brands use ${BRAND.name} to answer stock, delivery and return questions from one WhatsApp inbox, broadcast new arrivals and offers, and let an AI agent handle repeat questions.`,
    sections: [
      {
        heading: "Sell and support on WhatsApp",
        body: `Shoppers ask before they buy and after they order. ${BRAND.name} keeps both in one place.`,
        points: [
          { title: "Pre-sale questions", body: "Answer size, stock and price questions quickly from a shared inbox." },
          { title: "Order support", body: "Handle delivery and return questions with quick replies and AI." },
          { title: "Offers and launches", body: "Broadcast new arrivals and festival sales to opted-in customers." },
        ],
      },
    ],
    faqs: [
      {
        q: "Can I send offers to my customers on WhatsApp?",
        a: `Yes, to customers who opted in, using Meta-approved marketing templates sent as a ${BRAND.name} broadcast.`,
      },
    ],
    related: ["broadcasts", "ai-agent", "shared-inbox"],
  },
  {
    slug: "education",
    group: "industry",
    navLabel: "Education and coaching",
    navBlurb: "Enquiries, admissions and fee reminders",
    seoTitle: "WhatsApp CRM for Coaching Institutes and Education",
    seoDescription:
      `Capture course enquiries with chat flows, track admissions in a pipeline and send fee reminders on WhatsApp with ${BRAND.name}.`,
    h1: "WhatsApp CRM for coaching institutes and education",
    intro:
      `Coaching institutes and schools use ${BRAND.name} to capture course enquiries with chat flows, track each student from enquiry to enrolment in a pipeline, and send fee and class reminders on WhatsApp.`,
    sections: [
      {
        heading: "Turn course enquiries into admissions",
        body: `Enquiries spike after every ad or result. ${BRAND.name} makes sure each one gets a follow-up.`,
        points: [
          { title: "Enquiry flows", body: "Collect the student's name, class and course of interest." },
          { title: "Admissions pipeline", body: "Track every lead from new enquiry to enrolled." },
          { title: "Fee reminders", body: "Send template reminders before fees are due." },
        ],
      },
    ],
    faqs: [
      {
        q: "Can counsellors share one WhatsApp number?",
        a: `Yes. Every counsellor signs in to ${BRAND.name} and replies from the institute's one WhatsApp Business number, with chats assigned to them.`,
      },
    ],
    related: ["automations", "sales-crm", "broadcasts"],
  },
  {
    slug: "real-estate",
    group: "industry",
    navLabel: "Real estate",
    navBlurb: "Leads, site visits and agent assignment",
    seoTitle: "WhatsApp CRM for Real Estate Agents and Builders",
    seoDescription:
      `Tag property leads by project and budget, assign them to agents and send site visit reminders on WhatsApp with ${BRAND.name}.`,
    h1: "WhatsApp CRM for real estate agents and builders",
    intro:
      `Real estate teams use ${BRAND.name} to tag WhatsApp leads by project and budget, assign them to the right agent, and send reminders before site visits, with every lead tracked in a pipeline.`,
    sections: [
      {
        heading: "Respond to property leads before competitors do",
        body: "Buyers message several agents at once. Speed and follow-up win the deal.",
        points: [
          { title: "Lead tagging", body: "Tag leads by project, budget and location." },
          { title: "Agent assignment", body: "Give every lead an owner, with internal notes." },
          { title: "Site visit reminders", body: "Automations remind buyers the day before a visit." },
        ],
      },
    ],
    faqs: [
      {
        q: "Can I broadcast new projects to past enquiries?",
        a: "Yes, to contacts who opted in, using an approved template with an image or brochure header.",
      },
    ],
    related: ["sales-crm", "automations", "broadcasts"],
  },
  {
    slug: "healthcare",
    group: "industry",
    navLabel: "Clinics and healthcare",
    navBlurb: "Appointments, reminders and follow-ups",
    seoTitle: "WhatsApp for Clinics: Appointments and Reminders",
    seoDescription:
      `Confirm appointments, send reminders and answer timing and fee questions on WhatsApp from one shared front-desk inbox with ${BRAND.name}.`,
    h1: "WhatsApp for clinics: appointments, reminders and follow-ups",
    intro:
      `Clinics and wellness centres use ${BRAND.name} so front-desk staff share one WhatsApp number to confirm appointments, send reminders and answer questions about timings and fees.`,
    sections: [
      {
        heading: "Run your front desk on WhatsApp",
        body: `Patients book and reschedule on WhatsApp. ${BRAND.name} keeps those chats off personal phones.`,
        points: [
          { title: "Appointment confirmations", body: "Send a utility template to confirm each booking." },
          { title: "Reminders", body: "Automated reminders reduce missed appointments." },
          { title: "Quick replies", body: "Answer timings, location and fee questions in a click." },
        ],
      },
    ],
    faqs: [
      {
        q: "Should the AI agent give medical advice?",
        a: "No. Use the AI agent only for practical questions like timings and fees, and hand medical questions to your staff.",
      },
    ],
    related: ["shared-inbox", "automations", "broadcasts"],
  },
  {
    slug: "travel",
    group: "industry",
    navLabel: "Travel and tours",
    navBlurb: "Packages, bookings and payment reminders",
    seoTitle: "WhatsApp CRM for Travel Agencies and Tour Operators",
    seoDescription:
      `Share packages, track bookings as deals and send payment and document reminders on WhatsApp with ${BRAND.name}.`,
    h1: "WhatsApp CRM for travel agencies and tour operators",
    intro:
      `Travel agencies use ${BRAND.name} to broadcast seasonal packages, keep long planning chats attached to each booking as a deal, and send payment and document reminders before departure.`,
    sections: [
      {
        heading: "From enquiry to departure on WhatsApp",
        body: `Trips take many messages to plan. ${BRAND.name} keeps them organised by booking.`,
        points: [
          { title: "Package broadcasts", body: "Send seasonal offers to past travellers who opted in." },
          { title: "Bookings as deals", body: "Track each trip's value and stage in a pipeline." },
          { title: "Reminders", body: "Payment and document reminders go out automatically." },
        ],
      },
    ],
    faqs: [
      {
        q: "Can several agents handle one traveller?",
        a: "Yes. The conversation, notes and deal are shared, so any agent can pick up where another left off.",
      },
    ],
    related: ["sales-crm", "broadcasts", "automations"],
  },
  {
    slug: "local-services",
    group: "industry",
    navLabel: "Salons and local services",
    navBlurb: "Bookings, no-show reminders and reviews",
    seoTitle: "WhatsApp Booking and Reminders for Salons and Local Services",
    seoDescription:
      `Share prices and slots with an AI agent, send booking reminders and ask for reviews on WhatsApp with ${BRAND.name}.`,
    h1: "WhatsApp bookings and reminders for salons and local services",
    intro:
      `Salons, studios and local service businesses use ${BRAND.name} to answer price and slot questions with an AI agent, send booking reminders that cut no-shows, and ask happy customers for reviews.`,
    sections: [
      {
        heading: "Never miss a booking message",
        body: `Bookings arrive while you are with a customer. ${BRAND.name} keeps them organised until you are free.`,
        points: [
          { title: "AI answers", body: "Share prices and services from your knowledge base." },
          { title: "Reminders", body: "Automated reminders before each appointment." },
          { title: "Review requests", body: "Ask for a review after the visit." },
        ],
      },
    ],
    faqs: [
      {
        q: `Is ${BRAND.name} too complex for a small business?`,
        a: "No. Starter is built for one or two people, and setup takes an afternoon.",
      },
    ],
    related: ["ai-agent", "automations", "shared-inbox"],
  },
  {
    slug: "sales-teams",
    group: "team",
    navLabel: "For sales teams",
    navBlurb: "Close more deals on WhatsApp",
    seoTitle: "WhatsApp for Sales Teams: Leads, Follow-ups and Pipelines",
    seoDescription:
      "Give your sales team one WhatsApp inbox, a deal pipeline and automated follow-ups so no lead goes cold.",
    h1: "WhatsApp for sales teams: leads, follow-ups and pipelines",
    intro:
      `Sales teams use ${BRAND.name} to assign every WhatsApp lead to an owner, track it on a pipeline, and automate follow-ups so no enquiry goes cold.`,
    sections: [
      {
        heading: "Close more deals on WhatsApp",
        body: `Buyers prefer WhatsApp. ${BRAND.name} gives sales teams the structure of a CRM inside it.`,
        points: [
          { title: "Lead ownership", body: "Assign leads and see who is working on what." },
          { title: "Pipelines", body: "Move deals through your stages with the chat attached." },
          { title: "Follow-up automations", body: "Nudge quiet leads after a few days." },
        ],
      },
    ],
    faqs: [
      {
        q: "Can managers see every salesperson's chats?",
        a: "Owners and admins can see all conversations. Agents see the chats they work on, and viewers can read without replying.",
      },
    ],
    related: ["sales-crm", "shared-inbox", "automations"],
  },
  {
    slug: "marketing-teams",
    group: "team",
    navLabel: "For marketing teams",
    navBlurb: "Broadcasts, segments and templates",
    seoTitle: "WhatsApp Marketing for Teams: Broadcasts and Segments",
    seoDescription:
      `Plan WhatsApp campaigns with segments, approved templates and delivery and read reports in ${BRAND.name}.`,
    h1: "WhatsApp marketing for teams: broadcasts and segments",
    intro:
      `Marketing teams use ${BRAND.name} to segment contacts with tags and fields, create and get templates approved, and send WhatsApp broadcasts with per-person delivery and read reports.`,
    sections: [
      {
        heading: "Run WhatsApp campaigns that reach people",
        body: `Your customers already read WhatsApp every day. ${BRAND.name} helps you reach them responsibly, with their permission.`,
        points: [
          { title: "Segments", body: "Target by tags and custom fields." },
          { title: "Templates", body: "Create, submit and track Meta approval." },
          { title: "Reports", body: "Sent, delivered, read and replied for every broadcast." },
        ],
      },
    ],
    faqs: [
      {
        q: "Do I need customers' permission to send marketing messages?",
        a: "Yes. WhatsApp's Business Messaging Policy requires opt-in before you send marketing messages.",
      },
    ],
    related: ["broadcasts", "automations", "sales-crm"],
  },
  {
    slug: "support-teams",
    group: "team",
    navLabel: "For support teams",
    navBlurb: "Faster answers with a shared inbox and AI",
    seoTitle: "WhatsApp Customer Support Software for Teams",
    seoDescription:
      "Answer customer support on WhatsApp faster with a shared inbox, quick replies, AI answers from your knowledge base and live response-time tracking.",
    h1: "WhatsApp customer support software for teams",
    intro:
      `Support teams use ${BRAND.name} to answer WhatsApp tickets from a shared inbox, reply faster with quick replies and AI, and track response times on a live dashboard.`,
    sections: [
      {
        heading: "Faster WhatsApp support, without more staff",
        body: "Let AI handle repeat questions and give your team the context to solve the rest.",
        points: [
          { title: "Shared inbox", body: "Assign, note and close conversations as a team." },
          { title: "AI answers", body: "The AI agent handles common questions from your knowledge base." },
          { title: "Response times", body: "Watch how fast customers get help." },
        ],
      },
    ],
    faqs: [
      {
        q: "Can the AI hand over to a person?",
        a: "Yes. Set a reply cap and the AI steps back so your team can take over the conversation.",
      },
    ],
    related: ["shared-inbox", "ai-agent", "automations"],
  },
];

/* ------------------------------------------------------------------ */
/* Shared FAQs: home page and /faq                                     */
/* ------------------------------------------------------------------ */

export const GENERAL_FAQS: Faq[] = [
  {
    q: `What is ${BRAND.name}?`,
    a: `${BRAND.name} is a WhatsApp CRM and shared team inbox for growing businesses. It brings WhatsApp chats, broadcasts, automations, an AI agent and sales pipelines into one product, built on the official WhatsApp Business Platform.`,
  },
  {
    q: "Do I need the WhatsApp Business API?",
    a: `Yes. ${BRAND.name} runs on Meta's official WhatsApp Business Platform, so your number is not at risk the way it is with unofficial tools. We guide you through connecting it.`,
  },
  {
    q: "Who pays for WhatsApp messages?",
    a: `Meta charges per delivered template message and bills your own WhatsApp Business account. ${BRAND.name} adds a platform fee of 10% of Meta's rate on each template message, paid from your ${BRAND.name} message wallet. You see both before you send. Each number also gets 1,000 free replies a month inside the 24-hour window; Meta charges for replies after that.`,
  },
  {
    q: "Can I keep my current WhatsApp number?",
    a: "Yes, if it can be moved to the WhatsApp Business Platform. A number used on the WhatsApp app has to be moved over, and we explain what that means before you switch.",
  },
  {
    q: "Do I need technical skills?",
    a: "No. Automations, flows and broadcasts are set up with forms and a visual builder. The API and webhooks are there if your developer wants them.",
  },
  {
    q: "Which AI does the AI agent use?",
    a: `Use ${BRAND.name} AI and pay by tokens from your AI wallet (1 credit = 1,000 tokens), or connect your own OpenAI or Anthropic key, stored encrypted, and pay the provider directly.`,
  },
  {
    q: "Is my customers' data safe?",
    a: "Each business's data is kept separate at the database level, traffic is encrypted, and access tokens are stored encrypted.",
  },
  {
    q: "Can I see a demo first?",
    a: `Yes. Message us on WhatsApp and we will show you ${BRAND.name} with your own use case.`,
  },
  {
    q: "Can I cancel any time?",
    a: "Yes. There is no lock-in: cancel whenever you like and keep access until the end of the period you paid for.",
  },
];

export const PRICING_FAQS: Faq[] = [
  {
    q: `How much does WhatsApp Business API cost with ${BRAND.name}?`,
    a: `Three parts: your ${BRAND.name} plan; Meta's per-message charges, which Meta bills to your own WhatsApp Business account; and ${BRAND.name}'s platform fee of 10% of Meta's rate per template message, paid from your message wallet. ${BRAND.name} AI is paid by tokens from a separate AI wallet, or by your own AI key.`,
  },
  {
    q: "What are the message wallet and the AI wallet?",
    a: `Two separate prepaid balances in ${BRAND.name}. The message wallet pays ${BRAND.name}'s platform fee on template messages; sending pauses when it is empty. The AI wallet pays for ${BRAND.name} AI by tokens used; AI pauses when it is empty. Keeping them apart means each cost is clear and one never uses the other's balance. The minimum recharge is ₹500.`,
  },
  {
    q: `Why is ${BRAND.name} AI charged by tokens and not per reply?`,
    a: "So you only pay for what each reply uses. A quick answer costs less than a long one. 1 credit = 1,000 tokens, counting what the AI reads plus what it writes, the same way OpenAI, Anthropic and Google count usage. Every reply is listed in your AI wallet with its token count.",
  },
  {
    q: "How will I know before a wallet runs out?",
    a: "Each wallet shows a usage bar since your last recharge: yellow at 70% used, orange at 80% and amber at 90%, when the workspace owner and admins get an alert. At 100% it turns red and that wallet's service pauses until you recharge.",
  },
  {
    q: "Are prices inclusive of GST?",
    a: "Plan prices are shown before 18% GST, which is added at checkout.",
  },
  {
    q: "Is there a free trial?",
    a: "Yes. Every plan starts with a 14-day free trial, and you do not need a card to start.",
  },
  {
    q: "Can I change plans later?",
    a: "Yes. You can move to a bigger or smaller plan as your team grows.",
  },
  {
    q: "What if I need more than the Pro plan?",
    a: "Message us on WhatsApp and we will put together a plan for larger teams.",
  },
];

export function findProduct(slug: string) {
  return PRODUCT_PAGES.find((p) => p.slug === slug);
}

export function findSolution(slug: string) {
  return SOLUTION_PAGES.find((p) => p.slug === slug);
}
