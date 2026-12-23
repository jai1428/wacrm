import type { MessageTemplate, TemplateButton } from '@/types';

/**
 * Ready-made WhatsApp templates by industry. Picking one fills the new
 * template form; the customer edits it and submits it to Meta as usual.
 *
 * Written to pass Meta review: variables never start or end the body and
 * never sit side by side, every variable has a sample, utility templates
 * carry no promotion, and marketing ones say how to stop messages.
 */
export interface LibraryTemplate {
  id: string;
  industry: Industry;
  title: string;
  /** When to use it, shown in the library. */
  useFor: string;
  name: string;
  category: Exclude<MessageTemplate['category'], 'Authentication'>;
  language: string;
  header_text?: string;
  body_text: string;
  body_samples: string[];
  footer_text?: string;
  buttons?: TemplateButton[];
}

export const INDUSTRIES = [
  'Retail & e-commerce',
  'Real estate',
  'Education & coaching',
  'Clinics & healthcare',
  'Restaurants & food',
  'Travel & hotels',
  'Salons & services',
  'Finance & insurance',
  'Any business',
] as const;

export type Industry = (typeof INDUSTRIES)[number];

const STOP = 'Reply STOP to opt out';

export const TEMPLATE_LIBRARY: LibraryTemplate[] = [
  // Retail & e-commerce
  {
    id: 'order_confirmed',
    industry: 'Retail & e-commerce',
    title: 'Order confirmed',
    useFor: 'Right after a customer places an order.',
    name: 'order_confirmed',
    category: 'Utility',
    language: 'en',
    header_text: 'Order confirmed',
    body_text:
      'Hi {{1}}, thank you for your order {{2}}. The total is {{3}}. We will message you again when it ships.',
    body_samples: ['Priya', '#MW1042', '₹1,499'],
    buttons: [{ type: 'QUICK_REPLY', text: 'Track my order' }],
  },
  {
    id: 'order_shipped',
    industry: 'Retail & e-commerce',
    title: 'Order shipped',
    useFor: 'When the parcel leaves your warehouse.',
    name: 'order_shipped',
    category: 'Utility',
    language: 'en',
    body_text:
      'Hi {{1}}, your order {{2}} has been shipped with {{3}}. You can track it with the link below.',
    body_samples: ['Priya', '#MW1042', 'Delhivery'],
    buttons: [{ type: 'URL', text: 'Track parcel', url: 'https://example.com/track/{{1}}', example: 'https://example.com/track/MW1042' }],
  },
  {
    id: 'order_delivered',
    industry: 'Retail & e-commerce',
    title: 'Order delivered',
    useFor: 'After delivery, to confirm and ask for feedback.',
    name: 'order_delivered',
    category: 'Utility',
    language: 'en',
    body_text:
      'Hi {{1}}, your order {{2}} has been delivered. If anything is wrong with it, reply to this message and we will help.',
    body_samples: ['Priya', '#MW1042'],
    buttons: [
      { type: 'QUICK_REPLY', text: 'All good' },
      { type: 'QUICK_REPLY', text: 'I have a problem' },
    ],
  },
  {
    id: 'cart_reminder',
    industry: 'Retail & e-commerce',
    title: 'Items left in cart',
    useFor: 'A few hours after someone leaves items in their cart.',
    name: 'cart_reminder',
    category: 'Marketing',
    language: 'en',
    body_text:
      'Hi {{1}}, you left {{2}} in your cart. It is still saved for you, and stock is limited. Tap below to finish your order.',
    body_samples: ['Rahul', 'the blue cotton kurta'],
    footer_text: STOP,
    buttons: [{ type: 'URL', text: 'View my cart', url: 'https://example.com/cart' }],
  },
  {
    id: 'festive_sale',
    industry: 'Retail & e-commerce',
    title: 'Festive sale',
    useFor: 'Diwali, Holi, Eid or end-of-season offers.',
    name: 'festive_sale',
    category: 'Marketing',
    language: 'en',
    header_text: 'Festive sale is live',
    body_text:
      'Hi {{1}}, our festive sale is here! Get {{2}} off on everything until {{3}}. Use code {{4}} at checkout.',
    body_samples: ['Anjali', '20%', '31 October', 'FEST20'],
    footer_text: STOP,
    buttons: [
      { type: 'QUICK_REPLY', text: 'Stop offers' },
      { type: 'URL', text: 'Shop now', url: 'https://example.com/sale' },
    ],
  },
  {
    id: 'back_in_stock',
    industry: 'Retail & e-commerce',
    title: 'Back in stock',
    useFor: 'When a product someone asked about is available again.',
    name: 'back_in_stock',
    category: 'Marketing',
    language: 'en',
    body_text: 'Good news {{1}}! {{2}} is back in stock. Order soon, as it sold out quickly last time.',
    body_samples: ['Rahul', 'The leather tote bag'],
    footer_text: STOP,
    buttons: [{ type: 'URL', text: 'Buy now', url: 'https://example.com/product' }],
  },

  // Real estate
  {
    id: 'site_visit_confirmed',
    industry: 'Real estate',
    title: 'Site visit confirmed',
    useFor: 'After a buyer books a site visit.',
    name: 'site_visit_confirmed',
    category: 'Utility',
    language: 'en',
    body_text:
      'Hi {{1}}, your site visit to {{2}} is confirmed for {{3}}. Our executive {{4}} will meet you at the site office.',
    body_samples: ['Vikram', 'Green Valley Phase 2', '14 Jan at 11 AM', 'Suresh'],
    buttons: [
      { type: 'QUICK_REPLY', text: 'Confirm' },
      { type: 'QUICK_REPLY', text: 'Reschedule' },
    ],
  },
  {
    id: 'new_project_launch',
    industry: 'Real estate',
    title: 'New project launch',
    useFor: 'Announcing a new project to past enquiries.',
    name: 'new_project_launch',
    category: 'Marketing',
    language: 'en',
    header_text: 'New launch',
    body_text:
      'Hi {{1}}, we have launched {{2}} in {{3}}, with homes starting at {{4}}. Would you like the brochure and floor plans?',
    body_samples: ['Vikram', 'Skyline Residency', 'New Town, Kolkata', '₹45 lakh'],
    footer_text: STOP,
    buttons: [
      { type: 'QUICK_REPLY', text: 'Send brochure' },
      { type: 'QUICK_REPLY', text: 'Book a site visit' },
    ],
  },
  {
    id: 'property_follow_up',
    industry: 'Real estate',
    title: 'Follow-up after visit',
    useFor: 'A day or two after a site visit.',
    name: 'property_follow_up',
    category: 'Marketing',
    language: 'en',
    body_text:
      'Hi {{1}}, thank you for visiting {{2}}. Do you have any questions about pricing, loans or possession dates? We are happy to help.',
    body_samples: ['Vikram', 'Green Valley'],
    footer_text: STOP,
    buttons: [{ type: 'QUICK_REPLY', text: 'Talk to an expert' }],
  },

  // Education & coaching
  {
    id: 'class_reminder',
    industry: 'Education & coaching',
    title: 'Class reminder',
    useFor: 'A few hours before a class or batch starts.',
    name: 'class_reminder',
    category: 'Utility',
    language: 'en',
    body_text: 'Hi {{1}}, a reminder that your {{2}} class starts at {{3}} today. Please join on time.',
    body_samples: ['Arjun', 'Physics', '5 PM'],
    buttons: [{ type: 'URL', text: 'Join class', url: 'https://example.com/class' }],
  },
  {
    id: 'fee_reminder',
    industry: 'Education & coaching',
    title: 'Fee due reminder',
    useFor: 'Before or on the fee due date.',
    name: 'fee_due_reminder',
    category: 'Utility',
    language: 'en',
    body_text:
      'Dear parent, the fee of {{1}} for {{2}} is due on {{3}}. Please pay on time to avoid a late fee. Ignore this if already paid.',
    body_samples: ['₹6,000', 'Arjun Sharma', '10 February'],
    buttons: [{ type: 'URL', text: 'Pay fee', url: 'https://example.com/pay' }],
  },
  {
    id: 'admission_open',
    industry: 'Education & coaching',
    title: 'Admissions open',
    useFor: 'New batch or session announcements.',
    name: 'admissions_open',
    category: 'Marketing',
    language: 'en',
    header_text: 'Admissions open',
    body_text:
      'Hi {{1}}, admissions for our {{2}} batch are now open. Classes start on {{3}} and seats are limited. Reply to book a free demo class.',
    body_samples: ['Neha', 'JEE 2027', '1 April'],
    footer_text: STOP,
    buttons: [{ type: 'QUICK_REPLY', text: 'Book free demo' }],
  },

  // Clinics & healthcare
  {
    id: 'appointment_confirmed',
    industry: 'Clinics & healthcare',
    title: 'Appointment confirmed',
    useFor: 'When a patient books an appointment.',
    name: 'appointment_confirmed',
    category: 'Utility',
    language: 'en',
    body_text:
      'Hi {{1}}, your appointment with {{2}} is confirmed for {{3}}. Please arrive 10 minutes early and bring any old reports.',
    body_samples: ['Meera', 'Dr. Banerjee', '15 Jan at 6:30 PM'],
    buttons: [
      { type: 'QUICK_REPLY', text: 'Confirm' },
      { type: 'QUICK_REPLY', text: 'Reschedule' },
    ],
  },
  {
    id: 'appointment_reminder',
    industry: 'Clinics & healthcare',
    title: 'Appointment reminder',
    useFor: 'The day before an appointment.',
    name: 'appointment_reminder',
    category: 'Utility',
    language: 'en',
    body_text: 'Hi {{1}}, a reminder of your appointment tomorrow at {{2}} with {{3}}. Reply if you need to change it.',
    body_samples: ['Meera', '6:30 PM', 'Dr. Banerjee'],
    buttons: [{ type: 'QUICK_REPLY', text: 'I will come' }, { type: 'QUICK_REPLY', text: 'Change time' }],
  },
  {
    id: 'report_ready',
    industry: 'Clinics & healthcare',
    title: 'Report ready',
    useFor: 'When lab results are ready to collect or download.',
    name: 'report_ready',
    category: 'Utility',
    language: 'en',
    body_text: 'Hi {{1}}, your {{2}} report is ready. You can collect it from the clinic or download it from the link below.',
    body_samples: ['Meera', 'blood test'],
    buttons: [{ type: 'URL', text: 'Download report', url: 'https://example.com/reports' }],
  },

  // Restaurants & food
  {
    id: 'table_booking',
    industry: 'Restaurants & food',
    title: 'Table booked',
    useFor: 'After a table reservation.',
    name: 'table_booking_confirmed',
    category: 'Utility',
    language: 'en',
    body_text: 'Hi {{1}}, your table for {{2}} is booked for {{3}}. We look forward to serving you.',
    body_samples: ['Karan', '4 people', 'Saturday at 8 PM'],
    buttons: [{ type: 'QUICK_REPLY', text: 'Cancel booking' }],
  },
  {
    id: 'food_order_ready',
    industry: 'Restaurants & food',
    title: 'Order on the way',
    useFor: 'When a delivery order leaves the kitchen.',
    name: 'food_order_on_the_way',
    category: 'Utility',
    language: 'en',
    body_text: 'Hi {{1}}, your order {{2}} is on its way and should reach you in about {{3}}. Enjoy your meal!',
    body_samples: ['Karan', '#2231', '25 minutes'],
  },
  {
    id: 'weekend_offer',
    industry: 'Restaurants & food',
    title: 'Weekend offer',
    useFor: 'Bringing regulars back on weekends or holidays.',
    name: 'weekend_food_offer',
    category: 'Marketing',
    language: 'en',
    body_text:
      'Hi {{1}}, this weekend enjoy {{2}} on all orders above {{3}}. Show this message at the counter or use code {{4}} online.',
    body_samples: ['Karan', '15% off', '₹800', 'WEEKEND15'],
    footer_text: STOP,
    buttons: [{ type: 'URL', text: 'Order now', url: 'https://example.com/menu' }],
  },

  // Travel & hotels
  {
    id: 'booking_confirmed_travel',
    industry: 'Travel & hotels',
    title: 'Booking confirmed',
    useFor: 'After a hotel or tour booking.',
    name: 'travel_booking_confirmed',
    category: 'Utility',
    language: 'en',
    header_text: 'Booking confirmed',
    body_text:
      'Hi {{1}}, your booking {{2}} at {{3}} is confirmed from {{4}}. We will share check-in details a day before.',
    body_samples: ['Sneha', 'BK7781', 'Sea View Resort, Goa', '20 to 23 Dec'],
  },
  {
    id: 'trip_reminder',
    industry: 'Travel & hotels',
    title: 'Trip reminder',
    useFor: 'A day before travel.',
    name: 'trip_reminder',
    category: 'Utility',
    language: 'en',
    body_text: 'Hi {{1}}, your trip to {{2}} starts tomorrow. Pickup is at {{3}}. Have a great journey!',
    body_samples: ['Sneha', 'Darjeeling', '6 AM from your hotel'],
  },

  // Salons & services
  {
    id: 'service_booking',
    industry: 'Salons & services',
    title: 'Booking confirmed',
    useFor: 'When a customer books a salon or home service.',
    name: 'service_booking_confirmed',
    category: 'Utility',
    language: 'en',
    body_text: 'Hi {{1}}, your {{2}} booking is confirmed for {{3}}. Reply if you need to change the time.',
    body_samples: ['Riya', 'hair spa', 'Sunday at 4 PM'],
    buttons: [{ type: 'QUICK_REPLY', text: 'Reschedule' }],
  },
  {
    id: 'service_due',
    industry: 'Salons & services',
    title: 'Service due again',
    useFor: 'Reminding regulars it is time for their next visit.',
    name: 'service_due_reminder',
    category: 'Marketing',
    language: 'en',
    body_text:
      'Hi {{1}}, it has been a while since your last {{2}}. Book this week and get {{3}} off your next visit.',
    body_samples: ['Riya', 'haircut', '10%'],
    footer_text: STOP,
    buttons: [{ type: 'QUICK_REPLY', text: 'Book now' }],
  },

  // Finance & insurance
  {
    id: 'emi_reminder',
    industry: 'Finance & insurance',
    title: 'EMI reminder',
    useFor: 'Before an EMI or premium due date.',
    name: 'emi_due_reminder',
    category: 'Utility',
    language: 'en',
    body_text:
      'Dear {{1}}, your EMI of {{2}} for loan {{3}} is due on {{4}}. Please keep enough balance in your account. Ignore if already paid.',
    body_samples: ['Mr. Das', '₹12,450', 'XXXX4821', '5 March'],
  },
  {
    id: 'policy_renewal',
    industry: 'Finance & insurance',
    title: 'Policy renewal',
    useFor: 'Before an insurance policy expires.',
    name: 'policy_renewal_reminder',
    category: 'Utility',
    language: 'en',
    body_text:
      'Dear {{1}}, your {{2}} policy {{3}} expires on {{4}}. Renew before the date to stay covered.',
    body_samples: ['Mr. Das', 'car insurance', 'POL55120', '28 February'],
    buttons: [{ type: 'URL', text: 'Renew now', url: 'https://example.com/renew' }],
  },

  // Any business
  {
    id: 'welcome',
    industry: 'Any business',
    title: 'Welcome message',
    useFor: 'For new leads from your website, ads or a QR code.',
    name: 'welcome_new_lead',
    category: 'Marketing',
    language: 'en',
    body_text:
      'Hi {{1}}, thanks for reaching out to {{2}}! How can we help you today? Pick an option below or type your question.',
    body_samples: ['Amit', 'Growwlisting'],
    footer_text: STOP,
    buttons: [
      { type: 'QUICK_REPLY', text: 'See prices' },
      { type: 'QUICK_REPLY', text: 'Talk to someone' },
    ],
  },
  {
    id: 'payment_reminder',
    industry: 'Any business',
    title: 'Payment reminder',
    useFor: 'For an unpaid invoice.',
    name: 'payment_reminder',
    category: 'Utility',
    language: 'en',
    body_text:
      'Hi {{1}}, a friendly reminder that invoice {{2}} for {{3}} is due on {{4}}. Ignore this message if you have already paid.',
    body_samples: ['Amit', 'INV-2041', '₹8,500', '15 January'],
    buttons: [{ type: 'URL', text: 'Pay now', url: 'https://example.com/pay' }],
  },
  {
    id: 'payment_received',
    industry: 'Any business',
    title: 'Payment received',
    useFor: 'After you receive a payment.',
    name: 'payment_received',
    category: 'Utility',
    language: 'en',
    body_text: 'Hi {{1}}, we have received your payment of {{2}} for {{3}}. Thank you!',
    body_samples: ['Amit', '₹8,500', 'invoice INV-2041'],
  },
  {
    id: 'feedback_request',
    industry: 'Any business',
    title: 'Ask for feedback',
    useFor: 'After a purchase, visit or service.',
    name: 'feedback_request',
    category: 'Marketing',
    language: 'en',
    body_text: 'Hi {{1}}, how was your experience with {{2}}? Your feedback helps us serve you better.',
    body_samples: ['Amit', 'our service'],
    footer_text: STOP,
    buttons: [
      { type: 'QUICK_REPLY', text: 'Great' },
      { type: 'QUICK_REPLY', text: 'Okay' },
      { type: 'QUICK_REPLY', text: 'Not happy' },
    ],
  },
  {
    id: 'missed_call',
    industry: 'Any business',
    title: 'Sorry we missed your call',
    useFor: 'When you could not take a customer call.',
    name: 'missed_call_follow_up',
    category: 'Utility',
    language: 'en',
    body_text:
      'Hi {{1}}, sorry we missed your call to {{2}}. Reply here with your question and our team will get back to you shortly.',
    body_samples: ['Amit', 'Growwlisting'],
  },
  {
    id: 'reopen_chat',
    industry: 'Any business',
    title: 'Reopen chat',
    useFor: 'After 24 hours of silence, so you can keep helping. Use it as your Reopen chat template.',
    name: 'reopen_chat',
    category: 'Marketing',
    language: 'en',
    body_text:
      'Hi {{1}}, thanks for chatting with us earlier. Reply to this message whenever you are ready and we will pick up where we left off.',
    body_samples: ['Priya'],
    footer_text: STOP,
    buttons: [{ type: 'QUICK_REPLY', text: 'Continue chat' }],
  },
  {
    id: 'reengage',
    industry: 'Any business',
    title: 'We miss you',
    useFor: 'Winning back customers who have not bought in a while.',
    name: 'we_miss_you',
    category: 'Marketing',
    language: 'en',
    body_text:
      'Hi {{1}}, it has been a while! Here is {{2}} off your next order as a welcome back gift. Use code {{3}} before it expires.',
    body_samples: ['Amit', '₹200', 'BACK200'],
    footer_text: STOP,
    buttons: [{ type: 'URL', text: 'Shop now', url: 'https://example.com' }],
  },
];
