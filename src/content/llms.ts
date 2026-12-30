import { BRAND, brandText } from '@/lib/brand'

/**
 * /llms.txt: a plain-text summary of the product for AI search engines.
 * Written with the original brand; brandText swaps in the current one.
 */
const TEXT = `# Metawox

> Metawox is a WhatsApp CRM and shared team inbox for growing businesses, built on the official WhatsApp Business Platform (Cloud API). It combines a shared inbox, broadcasts with approved templates, no-code automations and chat flows, an AI agent that answers from your own knowledge base, sales pipelines, and a REST API, webhooks and MCP server. Metawox is a product of Growwlisting, based in India.

Key facts:
- Runs on Meta's official WhatsApp Business Platform, not an unofficial WhatsApp Web tool.
- Plans: Starter (2 team members), Growth (5) and Pro (15). Launch prices are not yet published; every plan starts with a 14-day free trial, no card needed.
- Meta bills WhatsApp template message charges to the customer's own WhatsApp Business account. Metawox adds a platform fee of 10% of Meta's rate per template message, paid from a prepaid Metawox message wallet.
- Metawox AI is charged by tokens from a separate prepaid AI wallet: 1 credit = 1,000 tokens, counting input plus output tokens per AI call. Customers can use their own OpenAI or Anthropic API key instead.
- Wallets show usage since the last recharge: yellow at 70%, orange at 80%, amber at 90% (owner and admins alerted), red and paused at 100%. Minimum recharge is Rs 500.
- Contact: WhatsApp +91 83681 40344, or https://metawox.com/contact

## Product
- [Shared team inbox](https://metawox.com/features/shared-inbox): Metawox's shared inbox lets several team members answer customers from one WhatsApp Business number. Every chat is in one place, can be assigned to a person, and keeps its full history, notes and status.
- [Broadcasts and templates](https://metawox.com/features/broadcasts): Metawox sends WhatsApp broadcasts to your opted-in contacts using Meta-approved message templates. Each message can be personalised, and you see who received and read it.
- [Automations and chat flows](https://metawox.com/features/automations): Metawox automations run actions for you when something happens on WhatsApp, such as a new message, a keyword or a new contact. Chat flows guide customers through questions step by step and collect their details.
- [AI agent](https://metawox.com/features/ai-agent): The Metawox AI agent answers customer questions on WhatsApp using your own FAQs, policies and price lists, or drafts replies for your team to check. It hands the chat to a person when needed. Pay for it by the tokens it uses from your Metawox AI wallet, or run it on your own OpenAI or Anthropic key.
- [Sales CRM and pipelines](https://metawox.com/features/sales-crm): Metawox is a WhatsApp CRM: every chat is linked to a contact, and every enquiry can become a deal on a sales pipeline. Your team sees which leads are new, in progress or won, with the conversation attached.
- [Developer API](https://metawox.com/features/developer-api): Metawox includes a public REST API with scoped, revocable API keys, outgoing webhooks for events, and an MCP server that lets AI assistants work with your CRM.

## Solutions
- [Retail and D2C](https://metawox.com/solutions/retail-ecommerce): Retail and D2C brands use Metawox to answer stock, delivery and return questions from one WhatsApp inbox, broadcast new arrivals and offers, and let an AI agent handle repeat questions.
- [Education and coaching](https://metawox.com/solutions/education): Coaching institutes and schools use Metawox to capture course enquiries with chat flows, track each student from enquiry to enrolment in a pipeline, and send fee and class reminders on WhatsApp.
- [Real estate](https://metawox.com/solutions/real-estate): Real estate teams use Metawox to tag WhatsApp leads by project and budget, assign them to the right agent, and send reminders before site visits, with every lead tracked in a pipeline.
- [Clinics and healthcare](https://metawox.com/solutions/healthcare): Clinics and wellness centres use Metawox so front-desk staff share one WhatsApp number to confirm appointments, send reminders and answer questions about timings and fees.
- [Travel and tours](https://metawox.com/solutions/travel): Travel agencies use Metawox to broadcast seasonal packages, keep long planning chats attached to each booking as a deal, and send payment and document reminders before departure.
- [Salons and local services](https://metawox.com/solutions/local-services): Salons, studios and local service businesses use Metawox to answer price and slot questions with an AI agent, send booking reminders that cut no-shows, and ask happy customers for reviews.
- [For sales teams](https://metawox.com/solutions/sales-teams): Sales teams use Metawox to assign every WhatsApp lead to an owner, track it on a pipeline, and automate follow-ups so no enquiry goes cold.
- [For marketing teams](https://metawox.com/solutions/marketing-teams): Marketing teams use Metawox to segment contacts with tags and fields, create and get templates approved, and send WhatsApp broadcasts with per-person delivery and read reports.
- [For support teams](https://metawox.com/solutions/support-teams): Support teams use Metawox to answer WhatsApp tickets from a shared inbox, reply faster with quick replies and AI, and track response times on a live dashboard.

## Pricing and help
- [Pricing](https://metawox.com/pricing): Plans, a feature comparison and how WhatsApp Business API charges work.
- [Integrations](https://metawox.com/integrations): WhatsApp Cloud API, OpenAI, Anthropic, REST API, webhooks, MCP server and CSV import.
- [FAQ](https://metawox.com/faq): Answers about Metawox and the WhatsApp Business API.

## Common questions
- What is Metawox? Metawox is a WhatsApp CRM and shared team inbox for growing businesses. It brings WhatsApp chats, broadcasts, automations, an AI agent and sales pipelines into one product, built on the official WhatsApp Business Platform.
- Do I need the WhatsApp Business API? Yes. Metawox runs on Meta's official WhatsApp Business Platform, so your number is not at risk the way it is with unofficial tools. We guide you through connecting it.
- Who pays for WhatsApp messages? Meta charges per delivered template message and bills your own WhatsApp Business account. Metawox adds a platform fee of 10% of Meta's rate on each template message, paid from your Metawox message wallet. You see both before you send. Each number also gets 1,000 free replies a month inside the 24-hour window; Meta charges for replies after that.
- Can I keep my current WhatsApp number? Yes, if it can be moved to the WhatsApp Business Platform. A number used on the WhatsApp app has to be moved over, and we explain what that means before you switch.
- Do I need technical skills? No. Automations, flows and broadcasts are set up with forms and a visual builder. The API and webhooks are there if your developer wants them.
- Which AI does the AI agent use? Use Metawox AI and pay by tokens from your AI wallet (1 credit = 1,000 tokens), or connect your own OpenAI or Anthropic key, stored encrypted, and pay the provider directly.
- Is my customers' data safe? Each business's data is kept separate at the database level, traffic is encrypted, and access tokens are stored encrypted.
- Can I see a demo first? Yes. Message us on WhatsApp and we will show you Metawox with your own use case.
- Can I cancel any time? Yes. There is no lock-in: cancel whenever you like and keep access until the end of the period you paid for.

## Optional
- [Privacy policy](https://metawox.com/privacy)
- [Terms of service](https://metawox.com/terms)
`

export function llmsText(): string {
  return brandText(TEXT).split('Growwlisting').join(BRAND.company)
}
