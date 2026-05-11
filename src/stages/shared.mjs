import { Readable } from 'node:stream';
import Stripe from 'stripe';
import sharp from 'sharp';

export const SOURCE = 'stripe-transactions-generator';
export const BATCH = 'staged-artifacts';

function matrixTerms(left, right, target, joiner = ' ') {
  const values = [];

  for (const leftValue of left) {
    for (const rightValue of right) {
      values.push(`${leftValue}${joiner}${rightValue}`);

      if (values.length === target) {
        return values;
      }
    }
  }

  return values;
}

const NAME_PREFIXES = [
  'Maya', 'Noah', 'Sofia', 'Ethan', 'Lina', 'Theo', 'Amara', 'Niko', 'Elena', 'Jonas',
  'Iris', 'Leo', 'Nora', 'Mateo', 'Zoe', 'Owen', 'Anika', 'Felix', 'Mila', 'Kai',
  'Ari', 'Leila', 'Rafa', 'Mina', 'Julian'
];

const NAME_SUFFIXES = [
  'June', 'Rose', 'River', 'Sky', 'Vale', 'Noor', 'Jade', 'Paz', 'Luca', 'Sage',
  'Milo', 'Nina'
];

const SURNAME_PREFIXES = [
  'Chen', 'Patel', 'Martinez', 'Brooks', 'Kovacs', 'Morgan', 'Singh', 'Andreou', 'Rossi', 'Meyer',
  'Okafor', 'Novak', 'Silva', 'Haddad', 'Fischer', 'Costa', 'Bennett', 'Kim', 'Moreau', 'Iversen',
  'Sato', 'Nielsen', 'Hale', 'Rahman', 'Petrova'
];

const SURNAME_SUFFIXES = [
  'Stone', 'Park', 'Vale', 'North', 'West', 'Field', 'Bridge', 'Lake', 'Hill', 'Woods',
  'Lane', 'Hart', 'Moon', 'Reed', 'Fox', 'Gray', 'Shore', 'Bloom', 'Cove', 'Quinn'
];

const ADJECTIVE_LEFT = [
  'Midnight', 'Atlas', 'Lumen', 'Cedar', 'Northstar', 'Harbor', 'Bright', 'Summit', 'Urban', 'Paperplane',
  'Copper', 'Silver', 'Oak', 'Driftwood', 'Greenhouse', 'Redwood', 'Cloudberry', 'Moonlit', 'Riverstone', 'Lantern',
  'Marble', 'Field', 'Kindred', 'Morning', 'Pixel'
];

const ADJECTIVE_RIGHT = [
  'Reserve', 'Studio', 'Essential', 'Weekend', 'Family', 'Office', 'Seasonal', 'Collector', 'Mini', 'Max',
  'Workshop', 'Annual'
];

const PRODUCT_NOUN_LEFT = [
  'Espresso', 'Backpack', 'Desk Lamp', 'Pantry Kit', 'Cold Brew', 'Mug Set', 'Chair', 'Duffel', 'Linen Throw', 'Brand Audit',
  'Trail Jacket', 'Notebook', 'Desk Shelf', 'Matcha', 'Knife Roll', 'Dashboard', 'Candle Trio', 'Bike Tune-Up', 'Flower Box', 'Organizer',
  'Creative Retainer', 'Sourdough Class', 'Yoga Pass', 'Backup Plan', 'Sketchbook'
];

const PRODUCT_NOUN_RIGHT = [
  'Subscription', 'Bundle', 'Pack', 'Set', 'Plan', 'Kit', 'Box', 'Service', 'Session', 'Workshop',
  'Drop', 'Edition', 'Refill', 'Sampler', 'Upgrade', 'Membership', 'Delivery', 'Audit', 'Toolkit', 'Course'
];

const COMPANY_LEFT = [
  'Northstar', 'Atlas', 'BrightDesk', 'Harbor & Pine', 'Lumen', 'Cedar Cloud', 'Urban Loom', 'Blue Harbor', 'Summit Trail', 'Paperplane',
  'Copper Finch', 'Silverline', 'Oak & Ember', 'Driftwood', 'Greenhouse', 'Redwood', 'Cloudberry', 'Moonwell', 'Riverstone', 'Little Lantern',
  'Marble Fox', 'Field & Foundry', 'Kindred', 'Morning Cart', 'Pixel Orchard'
];

const COMPANY_RIGHT = [
  'Coffee Co.', 'Bike Studio', 'Software', 'Market', 'Home Goods', 'Kitchens', 'Supply', 'Analytics', 'Outfitters', 'Design Lab',
  'Booksellers', 'Wellness Club', 'Bakery', 'Workshop', 'Garden House', 'Travel Desk', 'Tea Room', 'Studio', 'Works', 'Collective'
];

const DISCOUNT_LEFT = [
  'Launch Week', 'Founders Circle', 'Spring Refresh', 'Team Upgrade', 'Loyal Customer', 'Early Access', 'Back Office', 'Weekend Market', 'First Order', 'Partner',
  'Holiday Prep', 'Summer Stock-Up', 'Coffee Break', 'Studio Opening', 'Referral', 'Renewal', 'Beta Crew', 'VIP', 'Warehouse', 'Community',
  'Creator', 'New Store', 'Desk Reset', 'Market Day', 'Gift Season'
];

const DISCOUNT_RIGHT = [
  'Deal', 'Credit', 'Discount', 'Promo', 'Thank You', 'Offer', 'Reward', 'Bonus', 'Perk', 'Savings',
  'Voucher', 'Pass'
];

const SHIPPING_LEFT = [
  'Standard', 'Priority', 'Downtown', 'Weekend', 'International', 'White Glove', 'Express', 'Carbon-Neutral', 'Local', 'Morning',
  'Evening', 'Studio', 'Warehouse', 'Bike Courier', 'Harbor', 'Cross-Country', 'Regional', 'Same-Day', 'Next-Day', 'Economy',
  'Market', 'Quiet Hours', 'Front Desk', 'Concierge', 'Neighborhood'
];

const SHIPPING_RIGHT = [
  'Ground', 'Courier', 'Same-Day', 'Delivery', 'Economy', 'Setup', 'Freight', 'Drop-Off', 'Pickup', 'Dispatch',
  'Route', 'Parcel'
];

const FEATURE_PREFIXES = [
  'Priority', 'Advanced', 'Unlimited', 'Smart', 'Concierge', 'Team', 'Founder', 'Seasonal', 'Express', 'Private',
  'Automated', 'White-Glove', 'Real-Time', 'Premium', 'Embedded', 'Mobile', 'Partner', 'Custom', 'Instant', 'Global',
  'Quiet-Hours', 'Audit-Ready', 'Multi-Store', 'Early-Access', 'Dedicated'
];

const FEATURE_SUFFIXES = [
  'Reporting', 'Checkout', 'Inventory Sync', 'Support', 'Delivery Windows', 'Analytics', 'Seat Management', 'Revenue Forecasts',
  'Fraud Review', 'Subscription Controls', 'Webhook Replay', 'Invoice Routing', 'Portal Access', 'Bank Reconciliation',
  'Payout Scheduling', 'Tax Automation', 'Dispute Handling', 'Customer Segments', 'Product Bundles', 'Usage Tracking'
];

const FIRST_NAMES = matrixTerms(NAME_PREFIXES, NAME_SUFFIXES, 300);
const LAST_NAMES = matrixTerms(SURNAME_PREFIXES, SURNAME_SUFFIXES, 500);
const PRODUCT_ADJECTIVES = matrixTerms(ADJECTIVE_LEFT, ADJECTIVE_RIGHT, 300);
const PRODUCT_NOUNS = matrixTerms(PRODUCT_NOUN_LEFT, PRODUCT_NOUN_RIGHT, 500);
const COMPANY_PREFIXES = matrixTerms(ADJECTIVE_LEFT, COMPANY_LEFT, 300);
const COMPANY_SUFFIXES = matrixTerms(COMPANY_RIGHT, PRODUCT_NOUN_RIGHT, 500);
const DISCOUNT_PREFIXES = matrixTerms(DISCOUNT_LEFT, ADJECTIVE_RIGHT, 300);
const DISCOUNT_SUFFIXES = matrixTerms(DISCOUNT_RIGHT, PRODUCT_NOUN_RIGHT, 500);
const SHIPPING_PREFIXES = matrixTerms(SHIPPING_LEFT, ADJECTIVE_RIGHT, 300);
const SHIPPING_SUFFIXES = matrixTerms(SHIPPING_RIGHT, PRODUCT_NOUN_RIGHT, 500);
const FEATURE_NAMES = matrixTerms(FEATURE_PREFIXES, FEATURE_SUFFIXES, 500);

const CARD_PAYMENT_METHODS = [
  'pm_card_visa',
  'pm_card_mastercard',
  'pm_card_amex',
  'pm_card_discover',
  'pm_card_diners',
  'pm_card_jcb'
];

const COUNTRY_ADDRESSES = [
  { country: 'US', city: 'San Francisco', state: 'CA', postal_code: '94105', line1: '222 Market Street' },
  { country: 'GB', city: 'London', postal_code: 'EC1A 1BB', line1: '14 Charterhouse Square' },
  { country: 'DE', city: 'Berlin', postal_code: '10115', line1: '42 Invalidenstrasse' },
  { country: 'FR', city: 'Paris', postal_code: '75002', line1: '18 Rue Montmartre' },
  { country: 'NL', city: 'Amsterdam', postal_code: '1012 JS', line1: '9 Damrak' },
  { country: 'ES', city: 'Madrid', postal_code: '28013', line1: '21 Calle Mayor' },
  { country: 'IT', city: 'Milan', postal_code: '20121', line1: '7 Via Brera' },
  { country: 'CY', city: 'Nicosia', postal_code: '1010', line1: '5 Ledra Street' },
  { country: 'CA', city: 'Toronto', state: 'ON', postal_code: 'M5H 2N2', line1: '100 Queen Street West' },
  { country: 'AU', city: 'Sydney', state: 'NSW', postal_code: '2000', line1: '1 Martin Place' }
];

const PRODUCT_IMAGE_LIBRARY = [
  {
    keywords: ['coffee', 'espresso', 'cold brew', 'matcha', 'tea'],
    query: 'coffee',
    urls: ['https://images.unsplash.com/photo-1495474472287-4d71bcdd2085?auto=format&fit=crop&w=1200&q=80']
  },
  {
    keywords: ['backpack', 'duffel', 'trail jacket'],
    query: 'backpack',
    urls: ['https://images.unsplash.com/photo-1553062407-98eeb64c6a62?auto=format&fit=crop&w=1200&q=80']
  },
  {
    keywords: ['desk lamp', 'desk shelf', 'organizer', 'notebook', 'sketchbook'],
    query: 'desk organizer',
    urls: ['https://images.unsplash.com/photo-1494438639946-1ebd1d20bf85?auto=format&fit=crop&w=1200&q=80']
  },
  {
    keywords: ['pantry', 'sourdough', 'knife roll'],
    query: 'kitchen pantry',
    urls: ['https://images.unsplash.com/photo-1509440159596-0249088772ff?auto=format&fit=crop&w=1200&q=80']
  },
  {
    keywords: ['mug'],
    query: 'ceramic mug',
    urls: ['https://images.unsplash.com/photo-1517256064527-09c73fc73e38?auto=format&fit=crop&w=1200&q=80']
  },
  {
    keywords: ['chair'],
    query: 'chair',
    urls: ['https://images.unsplash.com/photo-1505693416388-ac5ce068fe85?auto=format&fit=crop&w=1200&q=80']
  },
  {
    keywords: ['linen throw'],
    query: 'linen blanket',
    urls: ['https://images.unsplash.com/photo-1583847268964-b28dc8f51f92?auto=format&fit=crop&w=1200&q=80']
  },
  {
    keywords: ['dashboard', 'brand audit', 'creative retainer', 'backup plan'],
    query: 'dashboard analytics',
    urls: ['https://images.unsplash.com/photo-1551288049-bebda4e38f71?auto=format&fit=crop&w=1200&q=80']
  },
  {
    keywords: ['candle'],
    query: 'candle',
    urls: ['https://images.unsplash.com/photo-1603006905003-be475563bc59?auto=format&fit=crop&w=1200&q=80']
  },
  {
    keywords: ['bike'],
    query: 'bicycle',
    urls: ['https://images.unsplash.com/photo-1485965120184-e220f721d03e?auto=format&fit=crop&w=1200&q=80']
  },
  {
    keywords: ['flower'],
    query: 'flower box',
    urls: ['https://images.unsplash.com/photo-1490750967868-88aa4486c946?auto=format&fit=crop&w=1200&q=80']
  },
  {
    keywords: ['yoga'],
    query: 'yoga',
    urls: ['https://images.unsplash.com/photo-1506126613408-eca07ce68773?auto=format&fit=crop&w=1200&q=80']
  },
  {
    keywords: ['default'],
    query: 'product',
    urls: ['https://images.unsplash.com/photo-1523275335684-37898b6baf30?auto=format&fit=crop&w=1200&q=80']
  }
];

const imageValidationCache = new Map();
const productImageUsageCache = new WeakMap();

export function pick(list, sequence, offset = 0) {
  return list[(sequence - 1 + offset) % list.length];
}

function hashText(value) {
  let hash = 2166136261;

  for (const char of String(value)) {
    hash ^= char.charCodeAt(0);
    hash = Math.imul(hash, 16777619);
  }

  return hash >>> 0;
}

export function nameSequence(context, category, sequence, salt = '') {
  const scope = `${context.runId}:${context.stage}:${category}:${sequence}:${salt}`;
  return (hashText(scope) % 150000) + 1;
}

export function customerName(sequence) {
  const first = pick(FIRST_NAMES, sequence);
  const last = pick(LAST_NAMES, Math.floor((sequence - 1) / FIRST_NAMES.length) + 1);
  return `${first} ${last}`;
}

export function companyName(sequence) {
  const prefix = pick(COMPANY_PREFIXES, sequence);
  const suffix = pick(COMPANY_SUFFIXES, Math.floor((sequence - 1) / COMPANY_PREFIXES.length) + 1);
  return `${prefix} ${suffix}`;
}

export function productName(sequence, variant = '') {
  const adjective = pick(PRODUCT_ADJECTIVES, sequence);
  const noun = pick(PRODUCT_NOUNS, Math.floor((sequence - 1) / PRODUCT_ADJECTIVES.length) + 1);
  return variant ? `${adjective} ${noun} ${variant}` : `${adjective} ${noun}`;
}

export function discountName(sequence) {
  const prefix = pick(DISCOUNT_PREFIXES, sequence);
  const suffix = pick(DISCOUNT_SUFFIXES, Math.floor((sequence - 1) / DISCOUNT_PREFIXES.length) + 1);
  return `${prefix} ${suffix}`;
}

export function shippingName(sequence) {
  const prefix = pick(SHIPPING_PREFIXES, sequence);
  const suffix = pick(SHIPPING_SUFFIXES, Math.floor((sequence - 1) / SHIPPING_PREFIXES.length) + 1);
  return `${prefix} ${suffix}`;
}

export function productDescription(sequence, purpose) {
  return `${productName(sequence)} from ${companyName(sequence)} for ${purpose}.`;
}

export function serviceNote(sequence, category) {
  return `${companyName(sequence)} ${category.replaceAll('_', ' ')} for ${customerName(sequence)}`;
}

export function scopedCustomerName(context, category, sequence) {
  return customerName(nameSequence(context, category, sequence, 'customer'));
}

export function scopedCompanyName(context, category, sequence) {
  return companyName(nameSequence(context, category, sequence, 'company'));
}

export function scopedProductName(context, category, sequence, variant = '') {
  return productName(nameSequence(context, category, sequence, 'product'), variant);
}

export function scopedDiscountName(context, category, sequence) {
  return discountName(nameSequence(context, category, sequence, 'discount'));
}

export function scopedShippingName(context, category, sequence) {
  return shippingName(nameSequence(context, category, sequence, 'shipping'));
}

export function scopedFeatureName(context, category, sequence, offset = 0) {
  const name = pick(FEATURE_NAMES, nameSequence(context, category, sequence, `feature_${offset}`));
  return name.slice(0, 80);
}

export function scopedFeatureLookupKey(context, category, sequence, offset = 0) {
  const feature = scopedFeatureName(context, category, sequence, offset)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  const hash = hashText(`${context.stage}:${context.runId}:${category}:${sequence}:${offset}:${feature}`).toString(36);
  const prefix = `${context.stage}_${context.runId}_${category}`
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 36);
  const tail = `${sequence}_${offset}_${feature}_${hash}`.slice(-40);
  return `${prefix}_${tail}`.slice(0, 80);
}

export function scopedMarketingFeatures(context, category, sequence, count = 5) {
  return Array.from({ length: count }, (_, index) => ({
    name: scopedFeatureName(context, category, sequence, index)
  }));
}

export function scopedTaxRateParams(context, category, sequence) {
  const taxCountries = [
    { country: 'US', state: 'CA', jurisdiction: 'California', tax_type: 'sales_tax', label: 'California Market' },
    { country: 'US', state: 'NY', jurisdiction: 'New York', tax_type: 'sales_tax', label: 'New York Counter' },
    { country: 'GB', jurisdiction: 'United Kingdom', tax_type: 'vat', label: 'London VAT' },
    { country: 'DE', jurisdiction: 'Germany', tax_type: 'vat', label: 'Berlin VAT' },
    { country: 'FR', jurisdiction: 'France', tax_type: 'vat', label: 'Paris VAT' },
    { country: 'NL', jurisdiction: 'Netherlands', tax_type: 'vat', label: 'Amsterdam VAT' },
    { country: 'CA', state: 'ON', jurisdiction: 'Ontario', tax_type: 'hst', label: 'Toronto HST' },
    { country: 'AU', jurisdiction: 'Australia', tax_type: 'gst', label: 'Sydney GST' },
    { country: 'JP', jurisdiction: 'Japan', tax_type: 'jct', label: 'Tokyo JCT' },
    { country: 'SG', jurisdiction: 'Singapore', tax_type: 'gst', label: 'Singapore GST' }
  ];
  const jurisdiction = pick(taxCountries, nameSequence(context, category, sequence, 'tax_country'));
  const rates = [3.75, 4.2, 5, 6.25, 7.5, 8.875, 9.25, 10, 12, 15, 19, 20, 21, 23];
  const percentage = pick(rates, nameSequence(context, category, sequence, 'tax_percentage'));

  return {
    display_name: `${jurisdiction.label} ${scopedDiscountName(context, category, sequence)}`.slice(0, 50),
    inclusive: nameSequence(context, category, sequence, 'tax_inclusive') % 3 === 0,
    percentage,
    country: jurisdiction.country,
    ...(jurisdiction.state ? { state: jurisdiction.state } : {}),
    jurisdiction: jurisdiction.jurisdiction,
    tax_type: jurisdiction.tax_type,
    description: `${scopedCompanyName(context, category, sequence)} tax rate for ${scopedProductName(context, category, sequence)}`,
    active: true
  };
}

export function scopedCouponTerms(context, category, sequence) {
  return couponTermsForSequence(context, category, sequence, 0);
}

function couponTermsForSequence(context, category, sequence, salt) {
  const termSequence = nameSequence(context, category, sequence, `coupon_terms_${salt}`);
  const percentValues = [5, 7, 10, 12, 15, 18, 20, 25, 30, 35, 40, 50];
  const durationMonths = [2, 3, 4, 5, 6, 9, 12, 18];
  const expiresInDays = [14, 21, 30, 45, 60, 90, 120];
  const maxRedemptions = 1 + (nameSequence(context, category, sequence, 'coupon_redemptions') % 24);
  const redeemBy = Math.floor(Date.now() / 1000)
    + pick(expiresInDays, termSequence) * 24 * 60 * 60;
  const base = {
    max_redemptions: maxRedemptions,
    redeem_by: redeemBy
  };

  switch (termSequence % 6) {
    case 0:
      return {
        ...base,
        percent_off: pick(percentValues, termSequence),
        duration: 'once'
      };
    case 1:
      return {
        ...base,
        percent_off: pick(percentValues, termSequence, 2),
        duration: 'repeating',
        duration_in_months: pick(durationMonths, termSequence)
      };
    case 2:
      return {
        ...base,
        percent_off: pick(percentValues, termSequence, 4),
        duration: 'forever'
      };
    case 3:
      return {
        ...base,
        amount_off: Math.round(scopedAmount(context, `${category}_amount_off`, sequence, 500, 9500) / 50) * 50,
        currency: context.currency,
        duration: 'once'
      };
    case 4:
      return {
        ...base,
        amount_off: Math.round(scopedAmount(context, `${category}_amount_off`, sequence, 900, 12500) / 100) * 100,
        currency: context.currency,
        duration: 'repeating',
        duration_in_months: pick(durationMonths, termSequence, 3)
      };
    default:
      return {
        ...base,
        amount_off: Math.round(scopedAmount(context, `${category}_amount_off`, sequence, 1200, 16000) / 100) * 100,
        currency: context.currency,
        duration: 'forever'
      };
  }
}

export function couponTermsSignature(couponOrTerms) {
  const value = couponOrTerms.percent_off
    ? `${couponOrTerms.percent_off}%`
    : `${couponOrTerms.amount_off}:${couponOrTerms.currency}`;
  const duration = couponOrTerms.duration_in_months
    ? `${couponOrTerms.duration}:${couponOrTerms.duration_in_months}`
    : couponOrTerms.duration;

  return `${value}:${duration}`;
}

export async function uniqueCouponTerms(stripe, context, category, sequence) {
  const existingTerms = new Set();

  for await (const coupon of stripe.coupons.list({ limit: 100 })) {
    if (!coupon.deleted) {
      existingTerms.add(couponTermsSignature(coupon));
    }
  }

  for (let salt = 0; salt < 200; salt += 1) {
    const terms = couponTermsForSequence(context, category, sequence, salt);
    const signature = couponTermsSignature(terms);

    if (!existingTerms.has(signature)) {
      existingTerms.add(signature);
      return terms;
    }
  }

  throw new Error('No unique coupon terms available.');
}

export function scopedProductDescription(context, category, sequence, purpose) {
  const scopedSequence = nameSequence(context, category, sequence, 'product_description');
  return `${productName(scopedSequence)} from ${companyName(scopedSequence)} for ${purpose}.`;
}

function productImageEntryForName(name) {
  const normalized = name.toLowerCase();
  return PRODUCT_IMAGE_LIBRARY.find((item) => item.keywords.some((keyword) => normalized.includes(keyword)))
    || PRODUCT_IMAGE_LIBRARY.at(-1);
}

export function productImageUrlForName(name) {
  return productImageEntryForName(name).urls[0];
}

function productImageCandidatesForName(name, context, category, sequence, variant) {
  const entry = productImageEntryForName(name);
  const query = encodeURIComponent(entry.query);
  const seed = hashText(`${context.runId}:${context.stage}:${category}:${sequence}:${variant}:${name}`);
  const candidates = [...entry.urls];

  for (let index = 0; index < 80; index += 1) {
    candidates.push(`https://picsum.photos/seed/${query}-${seed + index}/600/600`);
  }

  return candidates;
}

function productImageFileName(name, context, category, sequence) {
  const slug = `${name}-${context.runId}-${category}-${sequence}`
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
  return `${slug || 'product-image'}.jpg`;
}

function looksLikeImage(buffer) {
  const signature = buffer.subarray(0, 12).toString('hex');
  return signature.startsWith('ffd8ff')
    || signature.startsWith('89504e47')
    || signature.startsWith('52494646');
}

export async function validateProductImageUrl(url) {
  if (imageValidationCache.has(url)) {
    return imageValidationCache.get(url);
  }

  const result = await (async () => {
    try {
      const response = await fetch(url, {
        redirect: 'follow',
        headers: {
          'user-agent': 'Mozilla/5.0'
        }
      });
      const contentType = response.headers.get('content-type') || '';
      const buffer = Buffer.from(await response.arrayBuffer());
      const valid = response.ok
        && contentType.toLowerCase().startsWith('image/')
        && buffer.length > 1024
        && looksLikeImage(buffer);

      return {
        valid,
        finalUrl: response.url,
        contentType,
        bytes: buffer.length
      };
    } catch (error) {
      return {
        valid: false,
        finalUrl: url,
        contentType: '',
        bytes: 0,
        error: error.message
      };
    }
  })();

  imageValidationCache.set(url, result);
  return result;
}

export async function isValidProductImageUrl(url) {
  return (await validateProductImageUrl(url)).valid;
}

export function isStripeHostedProductImageUrl(url) {
  try {
    const parsed = new URL(url);
    return parsed.hostname === 'files.stripe.com' && parsed.pathname.startsWith('/links/');
  } catch {
    return false;
  }
}

async function fetchProductImageCandidate(url) {
  const response = await fetch(url, {
    redirect: 'follow',
    headers: {
      'user-agent': 'Mozilla/5.0'
    }
  });
  const contentType = response.headers.get('content-type') || '';
  const buffer = Buffer.from(await response.arrayBuffer());
  const valid = response.ok
    && contentType.toLowerCase().startsWith('image/')
    && buffer.length > 1024
    && looksLikeImage(buffer);

  if (!valid) {
    throw new Error(`Candidate image is not valid: ${url}`);
  }

  return {
    buffer,
    finalUrl: response.url,
    contentType,
    bytes: buffer.length
  };
}

async function compressProductImage(buffer) {
  return sharp(buffer)
    .rotate()
    .resize(480, 480, {
      fit: 'cover',
      withoutEnlargement: true
    })
    .jpeg({
      quality: 76,
      mozjpeg: true
    })
    .toBuffer();
}

async function uploadProductImageAsset(stripe, name, context, category, sequence, sourceUrl, sourceFinalUrl, sourceBuffer) {
  const compressed = await compressProductImage(sourceBuffer);
  const fileName = productImageFileName(name, context, category, sequence);
  const stream = Readable.from(compressed);
  stream.path = fileName;
  const imageMetadata = metadata(context, `${category}_product_images`, sequence, {
    product_image_name: name.slice(0, 120),
    source_image_url: sourceUrl.slice(0, 500),
    source_image_final_url: sourceFinalUrl.slice(0, 500),
    compressed_bytes: String(compressed.length)
  });
  const file = await stripe.files.create({
    file: {
      data: stream,
      name: fileName,
      type: 'image/jpeg'
    },
    purpose: 'business_logo',
    file_link_data: {
      create: true,
      metadata: imageMetadata
    }
  });
  let fileLink = file.links?.data?.[0];

  if (!fileLink?.url) {
    fileLink = await stripe.fileLinks.create({
      file: file.id,
      metadata: imageMetadata
    });
  }

  const hostedValidation = await validateProductImageUrl(fileLink.url);

  if (!hostedValidation.valid) {
    throw new Error(`Uploaded Stripe image link is not valid: ${fileLink.url}`);
  }

  return {
    url: fileLink.url,
    fileId: file.id,
    fileLinkId: fileLink.id,
    sourceUrl,
    sourceFinalUrl,
    sourceBytes: sourceBuffer.length,
    compressedBytes: compressed.length
  };
}

async function loadUsedProductImages(stripe) {
  if (productImageUsageCache.has(stripe)) {
    return productImageUsageCache.get(stripe);
  }

  const usage = {
    requestedUrls: new Set(),
    finalUrls: new Set(),
    sourceFinalUrls: new Set()
  };

  for await (const product of stripe.products.list({ limit: 100 })) {
    const metadataSourceFinalUrl = product.metadata?.image_source_final_url;

    if (metadataSourceFinalUrl) {
      usage.sourceFinalUrls.add(metadataSourceFinalUrl);
    }

    for (const imageUrl of product.images || []) {
      usage.requestedUrls.add(imageUrl);
      const validation = await validateProductImageUrl(imageUrl);

      if (validation.valid) {
        usage.finalUrls.add(validation.finalUrl);

        if (!isStripeHostedProductImageUrl(imageUrl)) {
          usage.sourceFinalUrls.add(validation.finalUrl);
        }
      }
    }
  }

  productImageUsageCache.set(stripe, usage);
  return usage;
}

export async function uniqueProductImageAssetForName(stripe, name, context, category, sequence, variant = '') {
  const usage = await loadUsedProductImages(stripe);
  let lastError = null;

  for (const candidate of productImageCandidatesForName(name, context, category, sequence, variant)) {
    if (usage.requestedUrls.has(candidate)) {
      continue;
    }

    const validation = await validateProductImageUrl(candidate);

    if (!validation.valid || usage.sourceFinalUrls.has(validation.finalUrl)) {
      continue;
    }

    try {
      const source = await fetchProductImageCandidate(candidate);
      const hosted = await uploadProductImageAsset(
        stripe,
        name,
        context,
        category,
        sequence,
        candidate,
        source.finalUrl,
        source.buffer
      );

      if (usage.finalUrls.has(hosted.url)) {
        continue;
      }

      usage.requestedUrls.add(candidate);
      usage.requestedUrls.add(hosted.url);
      usage.finalUrls.add(hosted.url);
      usage.sourceFinalUrls.add(source.finalUrl);
      return hosted;
    } catch (error) {
      lastError = error;
    }
  }

  const suffix = lastError ? ` Last error: ${lastError.message}` : '';
  throw new Error(`No valid unique image found for product "${name}".${suffix}`);
}

export async function uniqueProductImageUrlForName(stripe, name, context, category, sequence, variant = '') {
  return (await uniqueProductImageAssetForName(stripe, name, context, category, sequence, variant)).url;
}

export async function scopedProductImageUrl(stripe, context, category, sequence, variant = '') {
  const name = scopedProductName(context, category, sequence, variant);
  return uniqueProductImageUrlForName(stripe, name, context, category, sequence, variant);
}

export async function scopedProductImageAsset(stripe, context, category, sequence, variant = '') {
  const name = scopedProductName(context, category, sequence, variant);
  return uniqueProductImageAssetForName(stripe, name, context, category, sequence, variant);
}

export function scopedServiceNote(context, category, sequence) {
  return `${scopedCompanyName(context, category, sequence)} ${category.replaceAll('_', ' ')} for ${scopedCustomerName(context, category, sequence)}`;
}

export function scopedCardPaymentMethod(context, category, sequence) {
  return pick(CARD_PAYMENT_METHODS, nameSequence(context, category, sequence, 'payment_method'));
}

export function scopedAddress(context, category, sequence) {
  const base = pick(COUNTRY_ADDRESSES, nameSequence(context, category, sequence, 'country'));
  return {
    ...base,
    line1: `${100 + (nameSequence(context, category, sequence, 'street') % 899)} ${base.line1}`
  };
}

export function parseArgs(argv) {
  const args = {};

  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];

    if (!token.startsWith('--')) {
      continue;
    }

    const [rawKey, inlineValue] = token.slice(2).split('=', 2);
    const nextValue = argv[index + 1];

    if (inlineValue !== undefined) {
      args[rawKey] = inlineValue;
    } else if (nextValue && !nextValue.startsWith('--')) {
      args[rawKey] = nextValue;
      index += 1;
    } else {
      args[rawKey] = true;
    }
  }

  return args;
}

export function positiveInteger(value, fallback, name) {
  const parsed = Number.parseInt(value ?? fallback, 10);

  if (!Number.isSafeInteger(parsed) || parsed <= 0) {
    throw new Error(`${name} must be a positive integer.`);
  }

  return parsed;
}

export function requireTestKey() {
  const secretKey = process.env.STRIPE_SECRET_KEY;

  if (!secretKey) {
    throw new Error('Missing STRIPE_SECRET_KEY. Pass it as an environment variable or add it to .env.');
  }

  if (!secretKey.startsWith('sk_test_')) {
    throw new Error('Refusing to run: STRIPE_SECRET_KEY must be a Stripe test key starting with sk_test_.');
  }

  return secretKey;
}

export function createStripe() {
  return new Stripe(requireTestKey(), {
    appInfo: {
      name: SOURCE,
      version: '1.0.0'
    }
  });
}

export function runId() {
  return new Date().toISOString().replace(/[-:.TZ]/g, '').slice(0, 14);
}

export function simulatedDate(index) {
  const date = new Date(Date.UTC(2026, 0, 1 + (index % 365)));
  return date.toISOString().slice(0, 10);
}

export function amount(index, base, step) {
  const requested = base + index * step + ((index % 9) + 1) * 23;
  const minAmount = 500;
  const maxAmount = 5000;

  if (requested >= minAmount && requested <= maxAmount) {
    return requested;
  }

  return minAmount + (Math.abs(requested) % (maxAmount - minAmount + 1));
}

export function scopedAmount(context, category, sequence, base, spread = 9000) {
  const scopedSequence = nameSequence(context, category, sequence, 'amount');
  const categoryBand = (hashText(`${context.stage}:${category}`) % 97) * 37;
  const requested = base + categoryBand + (scopedSequence % spread);
  const minAmount = 500;
  const maxAmount = 5000;

  if (base >= minAmount && base <= maxAmount && requested <= maxAmount) {
    return requested;
  }

  return minAmount + (hashText(`${context.runId}:${context.stage}:${category}:${sequence}:small_amount`) % (maxAmount - minAmount + 1));
}

export function metadata(context, category, sequence, extra = {}) {
  return {
    source: SOURCE,
    batch: BATCH,
    run_id: context.runId,
    stage: context.stage,
    category,
    simulated_date: simulatedDate(sequence - 1),
    sequence: String(sequence),
    ...extra
  };
}

export function idempotencyKey(context, category, sequence, suffix = '') {
  const tail = suffix ? `-${suffix}` : '';
  return `${BATCH}-${context.runId}-${context.stage}-${category}-${sequence}${tail}`;
}

export function createSummary(stage) {
  return {
    stage,
    created: [],
    skipped: []
  };
}

export async function attempt(summary, label, fn) {
  try {
    const result = await fn();
    const id = result?.id ?? result?.object ?? 'ok';
    summary.created.push({ label, id });
    console.log(`  ok ${label}: ${id}`);
    return result;
  } catch (error) {
    summary.skipped.push({ label, message: error.message });
    console.log(`  skip ${label}: ${error.message}`);
    return null;
  }
}

export async function createCustomer(stripe, context, category, sequence, extra = {}) {
  const { skipDefaultPaymentMethod = false, ...customerExtra } = extra;
  const person = scopedCustomerName(context, category, sequence);
  const company = scopedCompanyName(context, category, sequence);
  const defaultPaymentMethod = scopedCardPaymentMethod(context, `${category}_default_payment_methods`, sequence);

  return stripe.customers.create({
    email: `${person.toLowerCase().replaceAll(' ', '.')}+${context.stage}-${context.runId}-${sequence}@example.com`,
    name: person,
    description: `${company} customer profile for ${context.stage} testing`,
    address: scopedAddress(context, category, sequence),
    ...(!skipDefaultPaymentMethod ? {
      payment_method: defaultPaymentMethod,
      invoice_settings: {
        default_payment_method: defaultPaymentMethod
      }
    } : {}),
    metadata: metadata(context, category, sequence),
    ...customerExtra
  });
}

export async function createConfirmedPayment(stripe, context, category, sequence, options = {}) {
  const customer = await createCustomer(stripe, context, `${category}_customers`, sequence);
  let paymentIntent;

  try {
    paymentIntent = await stripe.paymentIntents.create(
      {
        amount: options.paymentAmount ?? scopedAmount(context, category, sequence, 2500, 9000),
        currency: options.currency ?? context.currency,
        customer: customer.id,
        payment_method: options.paymentMethod ?? scopedCardPaymentMethod(context, category, sequence),
        confirm: options.confirm ?? true,
        capture_method: options.captureMethod,
        automatic_payment_methods: {
          enabled: true,
          allow_redirects: 'never'
        },
        description: scopedServiceNote(context, category, sequence),
        metadata: metadata(context, category, sequence),
        ...options.extra
      },
      {
        idempotencyKey: idempotencyKey(context, category, sequence, 'payment')
      }
    );
  } catch (error) {
    if (!options.allowPaymentError || !error.payment_intent) {
      throw error;
    }

    paymentIntent = error.payment_intent;
  }

  return { customer, paymentIntent };
}
