import 'dotenv/config';
import express from 'express';
import path from 'path';
import os from 'os';
import fs from 'fs/promises';
import fsSync from 'fs';
import crypto from 'crypto';
import cookieParser from 'cookie-parser';
import { fileURLToPath } from 'url';
import { createClient } from '@supabase/supabase-js';
import PDFDocument from 'pdfkit';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
app.set('trust proxy', 1);
const PORT = 3000;
const staticDir = path.join(__dirname, 'sophie-website');
const assetsImagesDir = path.join(__dirname, 'src', 'assets', 'images');
const publicSnapshotPath = path.join(staticDir, 'site-data.json');

const SUPABASE_URL = (process.env['SUPABASE_URL'] || '').trim();
const SUPABASE_SERVICE_ROLE_KEY = (process.env['SUPABASE_SERVICE_ROLE_KEY'] || '').trim();
const DEFAULT_ADMIN_EMAIL = 'sophie.nganga22@gmail.com';
const DEFAULT_ADMIN_PASSWORD_HASH = '890ae653a79df7d5451bd2653649d7c8:46a552fee673a63ffe966a16755ca3c695c3e77c0c413b3671f63045f822830ac162c8b419982299f8ee7f4d8a5be0155813ea8824d851e98bcea7ddcaf9f5e6';
const ENV_ADMIN_EMAIL = (process.env['ADMIN_EMAIL'] || DEFAULT_ADMIN_EMAIL).trim().toLowerCase();
const ENV_ADMIN_PASSWORD_HASH = (process.env['ADMIN_PASSWORD_HASH'] || DEFAULT_ADMIN_PASSWORD_HASH).trim();

function resolveSessionSecret() {
  const explicit = (process.env['SESSION_SECRET'] || '').trim();
  if (explicit) return explicit;
  const sharedMaterial = [SUPABASE_SERVICE_ROLE_KEY, ENV_ADMIN_EMAIL, ENV_ADMIN_PASSWORD_HASH].filter(Boolean).join('|');
  if (sharedMaterial) {
    return crypto.createHmac('sha256', 'safari-with-sophie-session-v1').update(sharedMaterial).digest('hex');
  }
  const secretFile = path.join(os.tmpdir(), 'safari-with-sophie-session.secret');
  try {
    const existing = fsSync.readFileSync(secretFile, 'utf8').trim();
    if (existing.length >= 32) return existing;
  } catch {}
  const generated = crypto.randomBytes(32).toString('hex');
  try {
    fsSync.writeFileSync(secretFile, generated, { mode: 0o600 });
  } catch {}
  return generated;
}

const SESSION_SECRET = resolveSessionSecret();

const hasSupabase = Boolean(SUPABASE_URL && SUPABASE_SERVICE_ROLE_KEY);
const supabase = hasSupabase
  ? createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
      auth: { persistSession: false, autoRefreshToken: false },
    })
  : null;

const isProduction = (process.env.NODE_ENV || '').trim().toLowerCase() === 'production';

const TOKEN_MAX_AGE_MS = 10 * 365 * 24 * 60 * 60 * 1000;
const ADMIN_COOKIE_NAME = 'sws_admin_session';
const revokedTokens = new Set();

const DEFAULT_CONTENTS = {
  brand_name: 'Sophie Adventure',
  hero_headline: 'Tembea Kenya with Sophie Adventure',
  hero_subtitle: '',
  hero_primary_cta: 'Plan my trip',
  hero_secondary_cta: 'Browse tours',
  tours_heading: 'Pick your kind of adventure',
  gallery_heading: 'Moments from the trail',
  gallery_subtitle: "Recent mornings across Kenya's parks, reserves, and coast.",
  plan_heading: 'Build your trip, then send it to Sophie',
  contact_heading: 'Sophie Adventure',
  contact_subtitle: 'Ask about dates, routes or prices.',
};

const DEFAULT_CONTACTS = {
  whatsapp: '',
  email: 'sophie.nganga22@gmail.com',
  phone_display: '',
  phone_labels: [],
  location: "Hell's Gate National Park, Naivasha, Kenya",
  hours: 'Daily, 7:00 AM - 8:00 PM EAT',
};

const DEFAULT_GALLERY = [
  {
    id: 'gal-mara',
    title: 'Golden hour lions',
    location: 'Maasai Mara',
    caption: 'Early morning pride resting beneath an acacia on the open savanna.',
    image_url: '/assets/images/gallery_mara_lions_1797412857732.jpg',
    sort_order: 1,
  },
  {
    id: 'gal-amboseli',
    title: 'Elephants beneath Kilimanjaro',
    location: 'Amboseli National Park',
    caption: 'Clear morning views of the mountain as herds cross the dusty plains.',
    image_url: '/assets/images/gallery_amboseli_elephants_1797412856259.jpg',
    sort_order: 2,
  },
  {
    id: 'gal-diani',
    title: 'Afternoon dhow sail',
    location: 'Diani Beach',
    caption: 'Calm turquoise water and coastal trade winds along the south coast.',
    image_url: '/assets/images/gallery_diani_dhow_1797412856365.jpg',
    sort_order: 3,
  },
];

const memoryStore = {
  contents: { ...DEFAULT_CONTENTS },
  contacts: { ...DEFAULT_CONTACTS },
  socialLinks: [],
  gallery: DEFAULT_GALLERY.map((g) => ({ ...g })),
  tours: [],
  adverts: [],
  trendPosts: [],
  facebookPages: [],
  media: new Map(),
};

let lastSnapshotJson = '';

function buildPublicSnapshotPayload(raw) {
  const c = raw?.contents || DEFAULT_CONTENTS;
  const contacts = normalizeContactsRow(raw?.contacts || DEFAULT_CONTACTS);
  const pickList = (val) => (Array.isArray(val) ? val : []);

  return {
    contents: {
      brand_name: c.brand_name ?? DEFAULT_CONTENTS.brand_name,
      hero_headline: c.hero_headline ?? DEFAULT_CONTENTS.hero_headline,
      hero_subtitle: c.hero_subtitle ?? '',
      hero_primary_cta: c.hero_primary_cta ?? DEFAULT_CONTENTS.hero_primary_cta,
      hero_secondary_cta: c.hero_secondary_cta ?? DEFAULT_CONTENTS.hero_secondary_cta,
      tours_heading: c.tours_heading ?? DEFAULT_CONTENTS.tours_heading,
      gallery_heading: c.gallery_heading ?? DEFAULT_CONTENTS.gallery_heading,
      gallery_subtitle: c.gallery_subtitle ?? DEFAULT_CONTENTS.gallery_subtitle,
      plan_heading: c.plan_heading ?? DEFAULT_CONTENTS.plan_heading,
      contact_heading: c.contact_heading ?? DEFAULT_CONTENTS.contact_heading,
      contact_subtitle: c.contact_subtitle ?? DEFAULT_CONTENTS.contact_subtitle,
    },
    contacts: {
      whatsapp: contacts.whatsapp || '',
      email: contacts.email || '',
      phone_display: contacts.phone_display || '',
      phone_labels: Array.isArray(contacts.phone_labels) ? contacts.phone_labels : [],
      location: contacts.location || '',
      hours: contacts.hours || '',
    },
    socialLinks: pickList(raw?.socialLinks).map((s) => ({
      id: s.id,
      platform: s.platform || '',
      label: s.label || '',
      url: s.url || '',
      sort_order: Number.isFinite(Number(s.sort_order)) ? Math.trunc(Number(s.sort_order)) : 0,
    })),
    gallery: pickList(raw?.gallery).map((g) => ({
      id: g.id,
      title: g.title || '',
      location: g.location || '',
      caption: g.caption || '',
      image_url: g.image_url || '',
      sort_order: Number.isFinite(Number(g.sort_order)) ? Math.trunc(Number(g.sort_order)) : 0,
    })),
    tours: pickList(raw?.tours).map((t) => ({
      id: t.id,
      name: t.name || '',
      category: t.category || '',
      duration: t.duration || '',
      description: t.description || '',
      color_top: t.color_top || '#f7a23b',
      color_bottom: t.color_bottom || '#8a3b1f',
      sort_order: Number.isFinite(Number(t.sort_order)) ? Math.trunc(Number(t.sort_order)) : 0,
    })),
    adverts: pickList(raw?.adverts)
      .filter((a) => a && a.is_active !== false)
      .map((a) => ({
        id: a.id,
        title: a.title || '',
        badge: a.badge || '',
        summary: a.summary || '',
        offer_text: a.offer_text || '',
        cta_label: a.cta_label || 'Book this offer',
        cta_url: a.cta_url || '',
        image_url: a.image_url || '',
        accent_color: a.accent_color || '#b81f34',
        is_active: true,
        sort_order: Number.isFinite(Number(a.sort_order)) ? Math.trunc(Number(a.sort_order)) : 0,
      })),
    trendPosts: pickList(raw?.trendPosts)
      .filter((p) => p && p.is_published !== false)
      .map((p) => ({
        id: p.id,
        title: p.title || '',
        region: p.region || 'Kenya',
        season_tag: p.season_tag || '',
        summary: p.summary || '',
        body: p.body || '',
        image_url: p.image_url || '',
        is_published: true,
        created_at: p.created_at || '',
      })),
  };
}

function loadPublicSnapshotSync() {
  try {
    if (!fsSync.existsSync(publicSnapshotPath)) return;
    const rawText = fsSync.readFileSync(publicSnapshotPath, 'utf8');
    const parsed = JSON.parse(rawText);
    if (!parsed || typeof parsed !== 'object') return;
    if (parsed.contents && typeof parsed.contents === 'object') {
      memoryStore.contents = { ...DEFAULT_CONTENTS, ...parsed.contents };
    }
    if (parsed.contacts && typeof parsed.contacts === 'object') {
      memoryStore.contacts = normalizeContactsRow(parsed.contacts);
    }
    if (Array.isArray(parsed.socialLinks)) memoryStore.socialLinks = parsed.socialLinks;
    if (Array.isArray(parsed.gallery)) memoryStore.gallery = parsed.gallery;
    if (Array.isArray(parsed.tours) && parsed.tours.length > 0) memoryStore.tours = parsed.tours;
    if (Array.isArray(parsed.adverts)) memoryStore.adverts = parsed.adverts;
    if (Array.isArray(parsed.trendPosts)) memoryStore.trendPosts = parsed.trendPosts;
    lastSnapshotJson = `${JSON.stringify(buildPublicSnapshotPayload(memoryStore), null, 2)}\n`;
  } catch (err) {
    console.warn('[Server] Could not read site-data.json snapshot:', err?.message || err);
  }
}

async function writePublicSiteSnapshot(raw) {
  try {
    const sanitized = buildPublicSnapshotPayload(raw);
    const json = `${JSON.stringify(sanitized, null, 2)}\n`;
    if (json === lastSnapshotJson) return;
    await fs.writeFile(publicSnapshotPath, json, 'utf8');
    lastSnapshotJson = json;
  } catch (err) {
    console.warn('[Server] Could not write site-data.json snapshot:', err?.message || err);
  }
}

async function syncPublicSnapshot() {
  if (!supabase) {
    await writePublicSiteSnapshot(memoryStore);
    return;
  }
  try {
    const [contentsRes, contactsRes, socialRes, galleryRes, toursRes, advertsRes, trendsRes] =
      await Promise.all([
        supabase.from('site_contents').select('*').eq('id', 1).maybeSingle(),
        supabase.from('contact_info').select('*').eq('id', 1).maybeSingle(),
        supabase.from('social_links').select('*').order('sort_order', { ascending: true }).order('created_at', { ascending: true }),
        supabase.from('gallery_items').select('*').order('sort_order', { ascending: true }).order('created_at', { ascending: false }),
        supabase.from('tours').select('*').order('sort_order', { ascending: true }).order('created_at', { ascending: true }),
        supabase.from('adverts').select('*').order('sort_order', { ascending: true }).order('created_at', { ascending: false }),
        supabase.from('trend_posts').select('*').order('created_at', { ascending: false }),
      ]);

    const coreError =
      contentsRes.error || contactsRes.error || socialRes.error || galleryRes.error || toursRes.error;
    if (coreError) {
      if (isMissingTableError(coreError)) {
        await writePublicSiteSnapshot(memoryStore);
      }
      return;
    }

    const advertsData = advertsRes.error ? memoryStore.adverts : advertsRes.data || [];
    const trendsData = trendsRes.error ? memoryStore.trendPosts : trendsRes.data || [];

    await writePublicSiteSnapshot({
      contents: contentsRes.data || DEFAULT_CONTENTS,
      contacts: normalizeContactsRow(contactsRes.data || DEFAULT_CONTACTS),
      socialLinks: socialRes.data || [],
      gallery: galleryRes.data || [],
      tours: toursRes.data || [],
      adverts: advertsData,
      trendPosts: trendsData,
    });
  } catch (err) {
    console.warn('[Server] Public snapshot sync skipped:', err?.message || err);
  }
}

loadPublicSnapshotSync();

app.use(express.json({ limit: '6mb' }));
app.use(cookieParser());

app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});

app.use('/api/admin', (req, res, next) => {
  const isMutation =
    req.method === 'POST' || req.method === 'PUT' || req.method === 'PATCH' || req.method === 'DELETE';
  const skipped =
    req.path === '/login' ||
    req.path === '/setup' ||
    req.path === '/logout' ||
    req.path === '/upload' ||
    req.path.startsWith('/facebook');
  if (isMutation && !skipped) {
    res.on('finish', () => {
      if (res.statusCode >= 200 && res.statusCode < 300) {
        void syncPublicSnapshot();
      }
    });
  }
  next();
});

app.get('/sitemap.xml', (_req, res) => {
  const baseUrl = 'https://sophieadventure.co.ke';
  const urls = [
    { loc: `${baseUrl}/`, changefreq: 'daily', priority: '1.0' },
    { loc: `${baseUrl}/#tours`, changefreq: 'weekly', priority: '0.9' },
    { loc: `${baseUrl}/#gallery`, changefreq: 'weekly', priority: '0.8' },
    { loc: `${baseUrl}/#plan`, changefreq: 'monthly', priority: '0.8' },
    { loc: `${baseUrl}/#contact`, changefreq: 'monthly', priority: '0.7' },
  ];

  const tours = memoryStore.tours || [];
  tours.forEach(t => {
    urls.push({
      loc: `${baseUrl}/#tour-${t.id}`,
      changefreq: 'weekly',
      priority: '0.85',
    });
  });

  const posts = memoryStore.trendPosts || [];
  posts.forEach(p => {
    if (p.is_published !== false) {
      urls.push({
        loc: `${baseUrl}/#post-${p.id}`,
        changefreq: 'weekly',
        priority: '0.75',
      });
    }
  });

  const xmlUrls = urls.map(u => `  <url>\n    <loc>${u.loc.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&apos;')}</loc>\n    <changefreq>${u.changefreq}</changefreq>\n    <priority>${u.priority}</priority>\n  </url>`).join('\n');

  res.setHeader('Content-Type', 'application/xml; charset=utf-8');
  res.setHeader('Cache-Control', 'public, max-age=3600');
  res.send(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${xmlUrls}\n</urlset>\n`);
});

app.get('/robots.txt', (_req, res) => {
  res.setHeader('Content-Type', 'text/plain; charset=utf-8');
  res.setHeader('Cache-Control', 'public, max-age=3600');
  res.send(`# Sophie Adventure - Kenya Safaris & Tours Crawler Policy
User-agent: *
Allow: /
Disallow: /admin
Disallow: /api/

User-agent: Googlebot
Allow: /
Crawl-delay: 1

User-agent: Bingbot
Allow: /
Crawl-delay: 1

Sitemap: https://sophieadventure.co.ke/sitemap.xml
`);
});

app.use('/assets/images', express.static(assetsImagesDir));
app.use(express.static(staticDir));

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function verifyPasswordHash(password, stored) {
  if (!stored || typeof stored !== 'string' || !stored.includes(':')) return false;
  const [salt, expectedHex] = stored.split(':');
  if (!salt || !expectedHex) return false;
  try {
    const derived = crypto.scryptSync(password, salt, 64);
    const expected = Buffer.from(expectedHex, 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

function getAdminCookieOptions(req, includeMaxAge = true) {
  const isHttps = req.secure || req.headers['x-forwarded-proto'] === 'https' || req.headers['x-forwarded-ssl'] === 'on';
  const opts = {
    httpOnly: true,
    secure: isHttps,
    sameSite: 'none',
    path: '/',
  };
  if (includeMaxAge) opts.maxAge = TOKEN_MAX_AGE_MS;
  return opts;
}

function isSameOriginForAdminCookie(_req) {
  return true;
}

function signToken() {
  const payload = {
    role: 'admin',
    iat: Date.now(),
    jti: crypto.randomUUID(),
  };
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(body).digest('base64url');
  return `${body}.${sig}`;
}

function verifyTokenString(rawToken) {
  if (!rawToken || typeof rawToken !== 'string') return null;
  const token = rawToken.trim();
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [body, sig] = parts;
  const expectedSig = crypto.createHmac('sha256', SESSION_SECRET).update(body).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expectedBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
    return null;
  }
  try {
    const payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    if (!payload || payload.role !== 'admin') return null;
    if (revokedTokens.has(payload.jti)) return null;
    return payload;
  } catch {
    return null;
  }
}

function verifyRequestAdmin(req) {
  const authHeader = req.headers.authorization;
  if (authHeader && typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
    const payload = verifyTokenString(authHeader.slice(7));
    if (payload) return { payload, token: authHeader.slice(7).trim(), authType: 'bearer' };
  }
  const cookieToken = req.cookies?.[ADMIN_COOKIE_NAME];
  if (cookieToken) {
    const payload = verifyTokenString(cookieToken);
    if (payload) return { payload, token: cookieToken, authType: 'cookie' };
  }
  return null;
}

function requireAdmin(req, res, next) {
  res.setHeader('Cache-Control', 'no-store');
  const verified = verifyRequestAdmin(req);
  if (!verified) {
    return res.status(401).json({ error: 'Admin sign-in required.' });
  }
  const isMutation =
    req.method === 'POST' || req.method === 'PUT' || req.method === 'PATCH' || req.method === 'DELETE';
  if (verified.authType === 'cookie' && isMutation && !isSameOriginForAdminCookie(req)) {
    return res.status(403).json({ error: 'Forbidden origin.' });
  }
  req.adminSession = verified.payload;
  next();
}

function cleanStr(val, maxLen, required = false) {
  if (val === undefined || val === null) {
    if (required) return { error: 'Missing required text field.' };
    return { value: '' };
  }
  if (typeof val !== 'string') return { error: 'Invalid text value.' };
  const trimmed = val.trim();
  if (required && !trimmed) return { error: 'Required field cannot be empty.' };
  if (trimmed.length > maxLen) return { error: `Text exceeds maximum length of ${maxLen}.` };
  return { value: trimmed };
}

function validateUrl(val, allowLocalAsset = false) {
  if (typeof val !== 'string') return { error: 'URL must be text.' };
  const trimmed = val.trim();
  if (!trimmed || trimmed.length > 500) return { error: 'URL is required (max 500 chars).' };
  if (allowLocalAsset && /^\/(assets\/images|api\/media)\/[a-zA-Z0-9._-]+$/.test(trimmed)) {
    return { value: trimmed };
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return { error: 'Only http:// and https:// URLs are allowed.' };
    }
    return { value: parsed.toString() };
  } catch {
    return { error: 'Please enter a valid http:// or https:// URL.' };
  }
}

function validateColor(val, fallback) {
  if (typeof val !== 'string') return fallback;
  const trimmed = val.trim();
  return /^#[0-9a-fA-F]{6}$/.test(trimmed) ? trimmed : fallback;
}

function validateWhatsApp(val) {
  if (val === undefined || val === null) return { value: '' };
  if (typeof val !== 'string') return { error: 'Invalid WhatsApp number.' };
  const digits = val.replace(/[\s+()-]/g, '');
  if (!digits) return { value: '' };
  if (!/^\d{6,20}$/.test(digits)) {
    return { error: 'WhatsApp must contain 6 to 20 digits in international format.' };
  }
  return { value: digits };
}

function validateEmail(val) {
  if (val === undefined || val === null) return { value: '' };
  if (typeof val !== 'string') return { error: 'Invalid email address.' };
  const trimmed = val.trim();
  if (!trimmed) return { value: '' };
  if (trimmed.length > 160 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
    return { error: 'Please enter a valid email address.' };
  }
  return { value: trimmed };
}

function isMissingTableError(error) {
  if (!error) return false;
  const code = error.code || '';
  const msg = String(error.message || '');
  return code === '42P01' || code === 'PGRST205' || msg.includes('Could not find the table');
}

function handleStorageError(res, error, fallbackMessage) {
  console.error('[Server] Storage operation failed:', error?.message || error);
  if (isMissingTableError(error)) {
    return res.status(503).json({
      error: 'Supabase tables are not created yet. Run supabase/schema.sql in your Supabase SQL Editor.',
    });
  }
  return res.status(500).json({ error: fallbackMessage });
}


function detectImageMagic(buf, mimeType) {
  if (buf.length < 12) return false;
  if (mimeType === 'image/jpeg') return buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  if (mimeType === 'image/png') {
    return buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47;
  }
  if (mimeType === 'image/gif') {
    return buf[0] === 0x47 && buf[1] === 0x49 && buf[2] === 0x46 && buf[3] === 0x38;
  }
  if (mimeType === 'image/webp') {
    return (
      buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
      buf.subarray(8, 12).toString('ascii') === 'WEBP'
    );
  }
  return false;
}

// Public media endpoint for local preview uploads when Supabase Storage is not yet configured
app.get('/api/media/:id', (req, res) => {
  const id = req.params.id;
  if (!/^[a-zA-Z0-9._-]+$/.test(id)) return res.status(400).end();
  const entry = memoryStore.media.get(id);
  if (!entry) return res.status(404).end();
  res.setHeader('Content-Type', entry.mimeType);
  res.setHeader('Cache-Control', 'public, max-age=3600');
  res.send(entry.buffer);
});

// Public site data (returns drafts/inactive items only to authenticated admin callers)
app.get('/api/site', async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const isAdmin = Boolean(verifyRequestAdmin(req));

  if (!supabase) {
    return res.json({
      contents: memoryStore.contents,
      contacts: memoryStore.contacts,
      socialLinks: memoryStore.socialLinks,
      gallery: memoryStore.gallery,
      tours: memoryStore.tours,
      adverts: isAdmin ? memoryStore.adverts : memoryStore.adverts.filter((a) => a.is_active !== false),
      trendPosts: isAdmin ? memoryStore.trendPosts : memoryStore.trendPosts.filter((p) => p.is_published !== false),
    });
  }

  try {
    const [contentsRes, contactsRes, socialRes, galleryRes, toursRes, advertsRes, trendsRes] =
      await Promise.all([
        supabase.from('site_contents').select('*').eq('id', 1).maybeSingle(),
        supabase.from('contact_info').select('*').eq('id', 1).maybeSingle(),
        supabase.from('social_links').select('*').order('sort_order', { ascending: true }).order('created_at', { ascending: true }),
        supabase.from('gallery_items').select('*').order('sort_order', { ascending: true }).order('created_at', { ascending: false }),
        supabase.from('tours').select('*').order('sort_order', { ascending: true }).order('created_at', { ascending: true }),
        supabase.from('adverts').select('*').order('sort_order', { ascending: true }).order('created_at', { ascending: false }),
        supabase.from('trend_posts').select('*').order('created_at', { ascending: false }),
      ]);

    const coreError =
      contentsRes.error || contactsRes.error || socialRes.error || galleryRes.error || toursRes.error;
    if (coreError) {
      if (isMissingTableError(coreError)) {
        return res.json({
          contents: memoryStore.contents,
          contacts: memoryStore.contacts,
          socialLinks: memoryStore.socialLinks,
          gallery: memoryStore.gallery,
          tours: memoryStore.tours,
          adverts: isAdmin ? memoryStore.adverts : memoryStore.adverts.filter((a) => a.is_active !== false),
          trendPosts: isAdmin ? memoryStore.trendPosts : memoryStore.trendPosts.filter((p) => p.is_published !== false),
        });
      }
      throw coreError;
    }

    let advertsData = [];
    let schemaNeedsUpdate = false;
    if (advertsRes.error) {
      if (isMissingTableError(advertsRes.error)) {
        schemaNeedsUpdate = true;
        advertsData = memoryStore.adverts;
      } else {
        throw advertsRes.error;
      }
    } else {
      advertsData = advertsRes.data || [];
    }

    let trendsData = [];
    if (trendsRes.error) {
      if (isMissingTableError(trendsRes.error)) {
        schemaNeedsUpdate = true;
        trendsData = memoryStore.trendPosts;
      } else {
        throw trendsRes.error;
      }
    } else {
      trendsData = trendsRes.data || [];
    }

    const normalizedContacts = normalizeContactsRow(contactsRes.data || DEFAULT_CONTACTS);
    const rawContents = contentsRes.data || DEFAULT_CONTENTS;
    const oldIntro =
      'Tell Sophie what you dream of seeing and she will help you plan it. You talk to your guide directly, from the first question to the last game drive.';
    const normalizedContents =
      rawContents.hero_subtitle === oldIntro ? { ...rawContents, hero_subtitle: '' } : rawContents;

    const payload = {
      contents: normalizedContents,
      contacts: normalizedContacts,
      socialLinks: socialRes.data || [],
      gallery: galleryRes.data || [],
      tours: toursRes.data || [],
      adverts: isAdmin ? advertsData : advertsData.filter((a) => a.is_active !== false),
      trendPosts: isAdmin ? trendsData : trendsData.filter((p) => p.is_published !== false),
      ...(isAdmin && schemaNeedsUpdate ? { schemaNeedsUpdate: true } : {}),
    };

    void writePublicSiteSnapshot({
      ...payload,
      adverts: advertsData,
      trendPosts: trendsData,
    });

    return res.json(payload);
  } catch (error) {
    console.error('[Server] Failed loading site data:', error?.message || error);
    return res.status(500).json({ error: 'Unable to load site data.' });
  }
});

// Admin auth status
app.get('/api/admin/status', async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  try {
    const needsSetup = false;
    const verified = verifyRequestAdmin(req);
    const authenticated = Boolean(verified);
    const configured = Boolean(ENV_ADMIN_EMAIL && ENV_ADMIN_PASSWORD_HASH);
    return res.json({
      needsSetup,
      authenticated,
      configured,
      supabaseConfigured: hasSupabase,
      ...(verified ? { token: verified.token } : {}),
    });
  } catch (error) {
    return handleStorageError(res, error, 'Unable to check admin status.');
  }
});

app.post('/api/admin/setup', async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  return res.status(403).json({ error: 'Admin account setup is disabled.' });
});

// Admin login
app.post('/api/admin/login', async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (!ENV_ADMIN_EMAIL || !ENV_ADMIN_PASSWORD_HASH) {
    return res.status(503).json({ error: 'Admin login is not configured on this server.' });
  }
  const emailCheck = validateEmail(req.body?.email);
  if (emailCheck.error) return res.status(400).json({ error: 'A valid email address is required.' });
  const passwordCheck = cleanStr(req.body?.password, 128, true);
  if (passwordCheck.error) return res.status(400).json({ error: 'Password is required.' });

  try {
    const emailMatches = crypto.timingSafeEqual(
      crypto.createHash('sha256').update(emailCheck.value.toLowerCase()).digest(),
      crypto.createHash('sha256').update(ENV_ADMIN_EMAIL).digest()
    );
    const valid = emailMatches && verifyPasswordHash(passwordCheck.value, ENV_ADMIN_PASSWORD_HASH);

    if (!valid) {
      return res.status(401).json({ error: 'Incorrect email or password.' });
    }

    const token = signToken();
    res.cookie(ADMIN_COOKIE_NAME, token, getAdminCookieOptions(req, true));
    return res.json({ token });
  } catch (error) {
    return handleStorageError(res, error, 'Unable to verify admin login.');
  }
});

app.post('/api/admin/logout', requireAdmin, (req, res) => {
  revokedTokens.add(req.adminSession.jti);
  res.clearCookie(ADMIN_COOKIE_NAME, getAdminCookieOptions(req, false));
  res.json({ ok: true });
});

// Update site contents
app.put('/api/admin/contents', requireAdmin, async (req, res) => {
  const b = req.body || {};
  const fields = {
    brand_name: cleanStr(b.brand_name, 80, true),
    hero_headline: cleanStr(b.hero_headline, 160, true),
    hero_subtitle: cleanStr(b.hero_subtitle, 500, false),
    hero_primary_cta: cleanStr(b.hero_primary_cta, 40, true),
    hero_secondary_cta: cleanStr(b.hero_secondary_cta, 40, true),
    tours_heading: cleanStr(b.tours_heading, 120, true),
    gallery_heading: cleanStr(b.gallery_heading, 120, true),
    gallery_subtitle: cleanStr(b.gallery_subtitle, 280, false),
    plan_heading: cleanStr(b.plan_heading, 140, true),
    contact_heading: cleanStr(b.contact_heading, 120, true),
    contact_subtitle: cleanStr(b.contact_subtitle, 280, false),
  };

  for (const [key, result] of Object.entries(fields)) {
    if (result.error) return res.status(400).json({ error: `${key}: ${result.error}` });
  }

  const payload = Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, v.value]));
  payload.updated_at = new Date().toISOString();

  if (!supabase) {
    memoryStore.contents = { ...memoryStore.contents, ...payload };
    return res.json(memoryStore.contents);
  }

  try {
    const { data, error } = await supabase
      .from('site_contents')
      .upsert({ id: 1, ...payload }, { onConflict: 'id' })
      .select()
      .single();
    if (error) return handleStorageError(res, error, 'Failed to update site contents.');
    return res.json(data);
  } catch (error) {
    return handleStorageError(res, error, 'Failed to update site contents.');
  }
});

function normalizeContactsRow(row) {
  const base = { ...DEFAULT_CONTACTS, ...(row || {}) };
  let labels = [];
  if (Array.isArray(base.phone_labels) && base.phone_labels.length > 0) {
    labels = base.phone_labels
      .filter((x) => typeof x === 'string')
      .map((x) => x.trim())
      .filter(Boolean);
  } else if (typeof base.phone_display === 'string' && base.phone_display.trim()) {
    labels = base.phone_display
      .split(/\s*[·\n]\s*/)
      .map((x) => x.trim())
      .filter(Boolean);
  }
  return {
    ...base,
    phone_labels: labels,
    phone_display: labels.join(' · '),
  };
}

function validatePhoneLabels(rawLabels, fallbackDisplay) {
  let candidates = [];
  if (Array.isArray(rawLabels)) {
    if (rawLabels.length > 10) {
      return { error: 'You can add up to 10 display phone labels.' };
    }
    for (const item of rawLabels) {
      if (typeof item !== 'string') {
        return { error: 'Each display phone label must be text.' };
      }
      const trimmed = item.trim();
      if (!trimmed) continue;
      if (trimmed.length > 60) {
        return { error: 'Each display phone label must be 60 characters or fewer.' };
      }
      candidates.push(trimmed);
    }
  } else if (typeof fallbackDisplay === 'string' && fallbackDisplay.trim()) {
    const trimmed = fallbackDisplay.trim();
    if (trimmed.length > 60) {
      return { error: 'Display phone label must be 60 characters or fewer.' };
    }
    candidates = [trimmed];
  }
  return { value: candidates };
}

function isMissingColumnError(error, colName) {
  if (!error) return false;
  const code = error.code || '';
  const msg = String(error.message || '');
  return (code === '42703' || code === 'PGRST204') && msg.includes(colName);
}

// Update contacts
app.put('/api/admin/contacts', requireAdmin, async (req, res) => {
  const b = req.body || {};
  const whatsapp = validateWhatsApp(b.whatsapp);
  const email = validateEmail(b.email);
  const phoneLabelsCheck = validatePhoneLabels(b.phone_labels, b.phone_display);
  const location = cleanStr(b.location, 120, false);
  const hours = cleanStr(b.hours, 120, false);

  for (const r of [whatsapp, email, phoneLabelsCheck, location, hours]) {
    if (r.error) return res.status(400).json({ error: r.error });
  }

  const phoneLabels = phoneLabelsCheck.value;
  const payload = {
    whatsapp: whatsapp.value,
    email: email.value,
    phone_display: phoneLabels.join(' · '),
    phone_labels: phoneLabels,
    location: location.value,
    hours: hours.value,
    updated_at: new Date().toISOString(),
  };

  if (!supabase) {
    memoryStore.contacts = { ...memoryStore.contacts, ...payload };
    return res.json(normalizeContactsRow(memoryStore.contacts));
  }

  try {
    let { data, error } = await supabase
      .from('contact_info')
      .upsert({ id: 1, ...payload }, { onConflict: 'id' })
      .select()
      .single();

    if (error && isMissingColumnError(error, 'phone_labels')) {
      const { phone_labels: _omit, ...legacyPayload } = payload;
      const retry = await supabase
        .from('contact_info')
        .upsert({ id: 1, ...legacyPayload }, { onConflict: 'id' })
        .select()
        .single();
      data = retry.data;
      error = retry.error;
    }

    if (error) return handleStorageError(res, error, 'Failed to update contact info.');
    return res.json(normalizeContactsRow(data));
  } catch (error) {
    return handleStorageError(res, error, 'Failed to update contact info.');
  }
});

// Social media links CRUD
app.post('/api/admin/social', requireAdmin, async (req, res) => {
  const b = req.body || {};
  const platform = cleanStr(b.platform, 40, true);
  const label = cleanStr(b.label, 80, true);
  const url = validateUrl(b.url, false);
  const sort_order = Number.isFinite(Number(b.sort_order)) ? Math.trunc(Number(b.sort_order)) : 0;

  for (const r of [platform, label, url]) {
    if (r.error) return res.status(400).json({ error: r.error });
  }

  const row = { platform: platform.value, label: label.value, url: url.value, sort_order };

  if (!supabase) {
    const created = { id: crypto.randomUUID(), ...row, created_at: new Date().toISOString() };
    memoryStore.socialLinks.push(created);
    return res.status(201).json(created);
  }

  try {
    const { data, error } = await supabase.from('social_links').insert(row).select().single();
    if (error) return handleStorageError(res, error, 'Failed to add social media link.');
    return res.status(201).json(data);
  } catch (error) {
    return handleStorageError(res, error, 'Failed to add social media link.');
  }
});

app.put('/api/admin/social/:id', requireAdmin, async (req, res) => {
  const id = req.params.id;
  if (!id || id.length > 80) return res.status(400).json({ error: 'Invalid link ID.' });

  const b = req.body || {};
  const platform = cleanStr(b.platform, 40, true);
  const label = cleanStr(b.label, 80, true);
  const url = validateUrl(b.url, false);
  const sort_order = Number.isFinite(Number(b.sort_order)) ? Math.trunc(Number(b.sort_order)) : 0;

  for (const r of [platform, label, url]) {
    if (r.error) return res.status(400).json({ error: r.error });
  }

  const row = { platform: platform.value, label: label.value, url: url.value, sort_order };

  if (!supabase) {
    const idx = memoryStore.socialLinks.findIndex((s) => s.id === id);
    if (idx === -1) return res.status(404).json({ error: 'Social link not found.' });
    memoryStore.socialLinks[idx] = { ...memoryStore.socialLinks[idx], ...row };
    return res.json(memoryStore.socialLinks[idx]);
  }

  try {
    const { data, error } = await supabase.from('social_links').update(row).eq('id', id).select().single();
    if (error) return handleStorageError(res, error, 'Failed to update social link.');
    return res.json(data);
  } catch (error) {
    return handleStorageError(res, error, 'Failed to update social link.');
  }
});

app.delete('/api/admin/social/:id', requireAdmin, async (req, res) => {
  const id = req.params.id;
  if (!id || id.length > 80) return res.status(400).json({ error: 'Invalid link ID.' });

  if (!supabase) {
    memoryStore.socialLinks = memoryStore.socialLinks.filter((s) => s.id !== id);
    return res.json({ ok: true });
  }

  try {
    const { error } = await supabase.from('social_links').delete().eq('id', id);
    if (error) return handleStorageError(res, error, 'Failed to delete social link.');
    return res.json({ ok: true });
  } catch (error) {
    return handleStorageError(res, error, 'Failed to delete social link.');
  }
});

// Upload gallery photo (to Supabase Storage when configured, else local media map)
app.post('/api/admin/upload', requireAdmin, async (req, res) => {
  if (isProduction && !supabase) {
    return res.status(503).json({
      error: 'Gallery storage is not configured. Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in the hosting environment.',
    });
  }
  const { filename, mimeType, dataBase64 } = req.body || {};
  const allowedMimes = {
    'image/jpeg': 'jpg',
    'image/png': 'png',
    'image/webp': 'webp',
    'image/gif': 'gif',
  };
  const ext = allowedMimes[mimeType];
  if (!ext) {
    return res.status(400).json({ error: 'Only JPEG, PNG, WebP, or GIF images are supported.' });
  }
  if (typeof dataBase64 !== 'string' || !dataBase64) {
    return res.status(400).json({ error: 'Image data is required.' });
  }

  const buf = Buffer.from(dataBase64, 'base64');
  if (buf.length === 0 || buf.length > 4 * 1024 * 1024) {
    return res.status(400).json({ error: 'Image must be smaller than 4 MB.' });
  }
  if (!detectImageMagic(buf, mimeType)) {
    return res.status(400).json({ error: 'File contents do not match a valid image format.' });
  }

  const safeBase = String(filename || 'photo')
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .slice(0, 40);
  const objectName = `${Date.now()}-${crypto.randomBytes(6).toString('hex')}-${safeBase}.${ext}`;

  if (supabase) {
    try {
      const { error: uploadErr } = await supabase.storage
        .from('gallery')
        .upload(objectName, buf, { contentType: mimeType, upsert: false });
      if (uploadErr) {
        return handleStorageError(res, uploadErr, 'Failed to upload image to Supabase Storage.');
      }
      const { data: pub } = supabase.storage.from('gallery').getPublicUrl(objectName);
      return res.status(201).json({ url: pub.publicUrl });
    } catch (error) {
      return handleStorageError(res, error, 'Failed to upload image.');
    }
  }

  memoryStore.media.set(objectName, { mimeType, buffer: buf });
  return res.status(201).json({ url: `/api/media/${objectName}` });
});

// Gallery items CRUD
app.post('/api/admin/gallery', requireAdmin, async (req, res) => {
  if (isProduction && !supabase) {
    return res.status(503).json({
      error: 'Gallery storage is not configured. Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in the hosting environment.',
    });
  }
  const b = req.body || {};
  const title = cleanStr(b.title, 120, false);
  const location = cleanStr(b.location, 100, false);
  const caption = cleanStr(b.caption, 400, false);
  const image_url = validateUrl(b.image_url, true);
  const sort_order = Number.isFinite(Number(b.sort_order)) ? Math.trunc(Number(b.sort_order)) : 0;

  for (const r of [title, location, caption, image_url]) {
    if (r.error) return res.status(400).json({ error: r.error });
  }

  const row = {
    title: title.value,
    location: location.value,
    caption: caption.value,
    image_url: image_url.value,
    sort_order,
  };

  if (!supabase) {
    const created = { id: crypto.randomUUID(), ...row, created_at: new Date().toISOString() };
    memoryStore.gallery.unshift(created);
    return res.status(201).json(created);
  }

  try {
    const { data, error } = await supabase.from('gallery_items').insert(row).select().single();
    if (error) return handleStorageError(res, error, 'Failed to add gallery item.');
    return res.status(201).json(data);
  } catch (error) {
    return handleStorageError(res, error, 'Failed to add gallery item.');
  }
});

app.put('/api/admin/gallery/:id', requireAdmin, async (req, res) => {
  if (isProduction && !supabase) {
    return res.status(503).json({
      error: 'Gallery storage is not configured. Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in the hosting environment.',
    });
  }
  const id = req.params.id;
  if (!id || id.length > 80) return res.status(400).json({ error: 'Invalid gallery ID.' });

  const b = req.body || {};
  const title = cleanStr(b.title, 120, false);
  const location = cleanStr(b.location, 100, false);
  const caption = cleanStr(b.caption, 400, false);
  const image_url = validateUrl(b.image_url, true);
  const sort_order = Number.isFinite(Number(b.sort_order)) ? Math.trunc(Number(b.sort_order)) : 0;

  for (const r of [title, location, caption, image_url]) {
    if (r.error) return res.status(400).json({ error: r.error });
  }

  const row = {
    title: title.value,
    location: location.value,
    caption: caption.value,
    image_url: image_url.value,
    sort_order,
  };

  if (!supabase) {
    const idx = memoryStore.gallery.findIndex((g) => g.id === id);
    if (idx === -1) return res.status(404).json({ error: 'Gallery item not found.' });
    memoryStore.gallery[idx] = { ...memoryStore.gallery[idx], ...row };
    return res.json(memoryStore.gallery[idx]);
  }

  try {
    const { data, error } = await supabase.from('gallery_items').update(row).eq('id', id).select().single();
    if (error) return handleStorageError(res, error, 'Failed to update gallery item.');
    return res.json(data);
  } catch (error) {
    return handleStorageError(res, error, 'Failed to update gallery item.');
  }
});

app.delete('/api/admin/gallery/:id', requireAdmin, async (req, res) => {
  if (isProduction && !supabase) {
    return res.status(503).json({
      error: 'Gallery storage is not configured. Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in the hosting environment.',
    });
  }
  const id = req.params.id;
  if (!id || id.length > 80) return res.status(400).json({ error: 'Invalid gallery ID.' });

  if (!supabase) {
    memoryStore.gallery = memoryStore.gallery.filter((g) => g.id !== id);
    return res.json({ ok: true });
  }

  try {
    const { error } = await supabase.from('gallery_items').delete().eq('id', id);
    if (error) return handleStorageError(res, error, 'Failed to delete gallery item.');
    return res.json({ ok: true });
  } catch (error) {
    return handleStorageError(res, error, 'Failed to delete gallery item.');
  }
});

// Tours CRUD
app.post('/api/admin/tours', requireAdmin, async (req, res) => {
  const b = req.body || {};
  const name = cleanStr(b.name, 100, true);
  const category = cleanStr(b.category, 60, true);
  const duration = cleanStr(b.duration, 40, true);
  const description = cleanStr(b.description, 400, true);
  const color_top = validateColor(b.color_top, '#f7a23b');
  const color_bottom = validateColor(b.color_bottom, '#8a3b1f');
  const sort_order = Number.isFinite(Number(b.sort_order)) ? Math.trunc(Number(b.sort_order)) : 0;

  for (const r of [name, category, duration, description]) {
    if (r.error) return res.status(400).json({ error: r.error });
  }

  const row = {
    name: name.value,
    category: category.value,
    duration: duration.value,
    description: description.value,
    color_top,
    color_bottom,
    sort_order,
  };

  if (!supabase) {
    const created = { id: crypto.randomUUID(), ...row, created_at: new Date().toISOString() };
    memoryStore.tours.push(created);
    return res.status(201).json(created);
  }

  try {
    const { data, error } = await supabase.from('tours').insert(row).select().single();
    if (error) return handleStorageError(res, error, 'Failed to add tour.');
    return res.status(201).json(data);
  } catch (error) {
    return handleStorageError(res, error, 'Failed to add tour.');
  }
});

app.put('/api/admin/tours/:id', requireAdmin, async (req, res) => {
  const id = req.params.id;
  if (!id || id.length > 80) return res.status(400).json({ error: 'Invalid tour ID.' });

  const b = req.body || {};
  const name = cleanStr(b.name, 100, true);
  const category = cleanStr(b.category, 60, true);
  const duration = cleanStr(b.duration, 40, true);
  const description = cleanStr(b.description, 400, true);
  const color_top = validateColor(b.color_top, '#f7a23b');
  const color_bottom = validateColor(b.color_bottom, '#8a3b1f');
  const sort_order = Number.isFinite(Number(b.sort_order)) ? Math.trunc(Number(b.sort_order)) : 0;

  for (const r of [name, category, duration, description]) {
    if (r.error) return res.status(400).json({ error: r.error });
  }

  const row = {
    name: name.value,
    category: category.value,
    duration: duration.value,
    description: description.value,
    color_top,
    color_bottom,
    sort_order,
  };

  if (!supabase) {
    const idx = memoryStore.tours.findIndex((t) => t.id === id);
    if (idx === -1) return res.status(404).json({ error: 'Tour not found.' });
    memoryStore.tours[idx] = { ...memoryStore.tours[idx], ...row };
    return res.json(memoryStore.tours[idx]);
  }

  try {
    const { data, error } = await supabase.from('tours').update(row).eq('id', id).select().single();
    if (error) return handleStorageError(res, error, 'Failed to update tour.');
    return res.json(data);
  } catch (error) {
    return handleStorageError(res, error, 'Failed to update tour.');
  }
});

app.delete('/api/admin/tours/:id', requireAdmin, async (req, res) => {
  const id = req.params.id;
  if (!id || id.length > 80) return res.status(400).json({ error: 'Invalid tour ID.' });

  if (!supabase) {
    memoryStore.tours = memoryStore.tours.filter((t) => t.id !== id);
    return res.json({ ok: true });
  }

  try {
    const { error } = await supabase.from('tours').delete().eq('id', id);
    if (error) return handleStorageError(res, error, 'Failed to delete tour.');
    return res.json({ ok: true });
  } catch (error) {
    return handleStorageError(res, error, 'Failed to delete tour.');
  }
});

// Adverts CRUD
function validateAdvertPayload(b) {
  const title = cleanStr(b.title, 120, true);
  const badge = cleanStr(b.badge, 40, false);
  const summary = cleanStr(b.summary, 400, true);
  const offer_text = cleanStr(b.offer_text, 120, false);
  const cta_label = cleanStr(b.cta_label, 40, false);
  const hasCtaUrl = typeof b.cta_url === 'string' && b.cta_url.trim().length > 0;
  const cta_url = hasCtaUrl ? validateUrl(b.cta_url, false) : { value: '' };
  const hasImg = typeof b.image_url === 'string' && b.image_url.trim().length > 0;
  const image_url = hasImg ? validateUrl(b.image_url, true) : { value: '' };

  for (const r of [title, badge, summary, offer_text, cta_label, cta_url, image_url]) {
    if (r.error) return { error: r.error };
  }

  return {
    row: {
      title: title.value,
      badge: badge.value,
      summary: summary.value,
      offer_text: offer_text.value,
      cta_label: cta_label.value || 'Book this offer',
      cta_url: cta_url.value,
      image_url: image_url.value,
      accent_color: validateColor(b.accent_color, '#b81f34'),
      is_active: b.is_active !== false,
      sort_order: Number.isFinite(Number(b.sort_order)) ? Math.trunc(Number(b.sort_order)) : 0,
    },
  };
}

app.post('/api/admin/adverts', requireAdmin, async (req, res) => {
  const checked = validateAdvertPayload(req.body || {});
  if (checked.error) return res.status(400).json({ error: checked.error });

  if (!supabase) {
    const created = { id: crypto.randomUUID(), ...checked.row, created_at: new Date().toISOString() };
    memoryStore.adverts.unshift(created);
    return res.status(201).json(created);
  }

  try {
    const { data, error } = await supabase.from('adverts').insert(checked.row).select().single();
    if (error) return handleStorageError(res, error, 'Failed to create advert.');
    return res.status(201).json(data);
  } catch (error) {
    return handleStorageError(res, error, 'Failed to create advert.');
  }
});

app.put('/api/admin/adverts/:id', requireAdmin, async (req, res) => {
  const id = req.params.id;
  if (!id || id.length > 80) return res.status(400).json({ error: 'Invalid advert ID.' });

  const checked = validateAdvertPayload(req.body || {});
  if (checked.error) return res.status(400).json({ error: checked.error });

  if (!supabase) {
    const idx = memoryStore.adverts.findIndex((a) => a.id === id);
    if (idx === -1) return res.status(404).json({ error: 'Advert not found.' });
    memoryStore.adverts[idx] = { ...memoryStore.adverts[idx], ...checked.row };
    return res.json(memoryStore.adverts[idx]);
  }

  try {
    const { data, error } = await supabase
      .from('adverts')
      .update(checked.row)
      .eq('id', id)
      .select()
      .single();
    if (error) return handleStorageError(res, error, 'Failed to update advert.');
    return res.json(data);
  } catch (error) {
    return handleStorageError(res, error, 'Failed to update advert.');
  }
});

app.delete('/api/admin/adverts/:id', requireAdmin, async (req, res) => {
  const id = req.params.id;
  if (!id || id.length > 80) return res.status(400).json({ error: 'Invalid advert ID.' });

  if (!supabase) {
    memoryStore.adverts = memoryStore.adverts.filter((a) => a.id !== id);
    return res.json({ ok: true });
  }

  try {
    const { error } = await supabase.from('adverts').delete().eq('id', id);
    if (error) return handleStorageError(res, error, 'Failed to delete advert.');
    return res.json({ ok: true });
  } catch (error) {
    return handleStorageError(res, error, 'Failed to delete advert.');
  }
});

// Kenya Tour Trends CRUD
function validateTrendPayload(b) {
  const title = cleanStr(b.title, 160, true);
  const region = cleanStr(b.region, 80, false);
  const season_tag = cleanStr(b.season_tag, 60, false);
  const summary = cleanStr(b.summary, 320, false);
  const body = cleanStr(b.body, 4000, true);
  const hasImg = typeof b.image_url === 'string' && b.image_url.trim().length > 0;
  const image_url = hasImg ? validateUrl(b.image_url, true) : { value: '' };

  for (const r of [title, region, season_tag, summary, body, image_url]) {
    if (r.error) return { error: r.error };
  }

  return {
    row: {
      title: title.value,
      region: region.value || 'Kenya',
      season_tag: season_tag.value,
      summary: summary.value,
      body: body.value,
      image_url: image_url.value,
      is_published: b.is_published !== false,
    },
  };
}

app.post('/api/admin/trends', requireAdmin, async (req, res) => {
  const checked = validateTrendPayload(req.body || {});
  if (checked.error) return res.status(400).json({ error: checked.error });

  if (!supabase) {
    const created = { id: crypto.randomUUID(), ...checked.row, created_at: new Date().toISOString() };
    memoryStore.trendPosts.unshift(created);
    return res.status(201).json(created);
  }

  try {
    const { data, error } = await supabase.from('trend_posts').insert(checked.row).select().single();
    if (error) return handleStorageError(res, error, 'Failed to publish tour trend post.');
    return res.status(201).json(data);
  } catch (error) {
    return handleStorageError(res, error, 'Failed to publish tour trend post.');
  }
});

app.put('/api/admin/trends/:id', requireAdmin, async (req, res) => {
  const id = req.params.id;
  if (!id || id.length > 80) return res.status(400).json({ error: 'Invalid post ID.' });

  const checked = validateTrendPayload(req.body || {});
  if (checked.error) return res.status(400).json({ error: checked.error });

  if (!supabase) {
    const idx = memoryStore.trendPosts.findIndex((p) => p.id === id);
    if (idx === -1) return res.status(404).json({ error: 'Trend post not found.' });
    memoryStore.trendPosts[idx] = { ...memoryStore.trendPosts[idx], ...checked.row };
    return res.json(memoryStore.trendPosts[idx]);
  }

  try {
    const { data, error } = await supabase
      .from('trend_posts')
      .update(checked.row)
      .eq('id', id)
      .select()
      .single();
    if (error) return handleStorageError(res, error, 'Failed to update tour trend post.');
    return res.json(data);
  } catch (error) {
    return handleStorageError(res, error, 'Failed to update tour trend post.');
  }
});

app.delete('/api/admin/trends/:id', requireAdmin, async (req, res) => {
  const id = req.params.id;
  if (!id || id.length > 80) return res.status(400).json({ error: 'Invalid post ID.' });

  if (!supabase) {
    memoryStore.trendPosts = memoryStore.trendPosts.filter((p) => p.id !== id);
    return res.json({ ok: true });
  }

  try {
    const { error } = await supabase.from('trend_posts').delete().eq('id', id);
    if (error) return handleStorageError(res, error, 'Failed to delete tour trend post.');
    return res.json({ ok: true });
  } catch (error) {
    return handleStorageError(res, error, 'Failed to delete tour trend post.');
  }
});

// ============================================================================
// Facebook Page OAuth & Direct Graph API Publishing
// ============================================================================
const FB_GRAPH_VERSION = 'v21.0';
const OAUTH_STATE_TTL_MS = 10 * 60 * 1000;
const MAX_OAUTH_PENDING_STATES = 1000;
const OAUTH_SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_OAUTH_SESSIONS = 5000;

const globalOAuthStore = globalThis;
const oauthPendingStates = (globalOAuthStore.__oauthPendingStates ??= new Map());
const oauthSessions = (globalOAuthStore.__oauthSessions ??= new Map());

const STATE_COOKIE_NAME = 'oauth_state_nonce';
const SESSION_COOKIE_NAME = 'oauth_session';

const BASE_COOKIE_OPTIONS = {
  httpOnly: true,
  secure: true,
  sameSite: 'none',
  path: '/',
};

const STATE_COOKIE_BASE = {
  httpOnly: true,
  secure: true,
  sameSite: 'none',
  path: '/auth/callback',
};

function getFacebookAppConfig() {
  return {
    appId: (process.env['FACEBOOK_APP_ID'] || '').trim(),
    appSecret: (process.env['FACEBOOK_APP_SECRET'] || '').trim(),
  };
}

function getAppUrl() {
  const raw = (process.env['APP_URL'] || 'http://localhost:3000').trim();
  return raw.replace(/\/+$/, '');
}

function getExpectedOrigin() {
  return new URL(getAppUrl()).origin;
}

function isAllowedRequestOrigin(req) {
  const originHeader = req.headers.origin;
  if (!originHeader || typeof originHeader !== 'string') return false;
  if (process.env['APP_URL']) {
    return originHeader === getExpectedOrigin();
  }
  const forwardedHost = req.headers['x-forwarded-host'] || req.headers.host;
  if (!forwardedHost) return false;
  return (
    originHeader === `https://${forwardedHost}` ||
    originHeader === `http://${forwardedHost}`
  );
}

function getRedirectUri(callbackPath = '/auth/callback') {
  return `${getAppUrl()}${callbackPath}`;
}

function sha256Hex(value) {
  return crypto.createHash('sha256').update(String(value), 'utf8').digest('hex');
}

function createOAuthState() {
  const now = Date.now();
  for (const [key, entry] of oauthPendingStates.entries()) {
    if (entry.expiresAt <= now) oauthPendingStates.delete(key);
  }
  while (oauthPendingStates.size >= MAX_OAUTH_PENDING_STATES) {
    const oldestKey = oauthPendingStates.keys().next().value;
    if (!oldestKey) break;
    oauthPendingStates.delete(oldestKey);
  }
  const state = crypto.randomBytes(32).toString('hex');
  const nonce = crypto.randomBytes(32).toString('hex');
  oauthPendingStates.set(state, {
    nonceHash: sha256Hex(nonce),
    expiresAt: now + OAUTH_STATE_TTL_MS,
  });
  return { state, nonce };
}

function consumeOAuthState(incomingState, cookieNonce) {
  if (!incomingState || !cookieNonce) return false;
  const entry = oauthPendingStates.get(incomingState);
  if (!entry) return false;
  oauthPendingStates.delete(incomingState);
  if (entry.expiresAt <= Date.now()) return false;

  const expectedBuf = Buffer.from(entry.nonceHash, 'utf8');
  const actualBuf = Buffer.from(sha256Hex(cookieNonce), 'utf8');
  return expectedBuf.length === actualBuf.length && crypto.timingSafeEqual(expectedBuf, actualBuf);
}

function saveOAuthSession(sessionId, sessionPayload) {
  const now = Date.now();
  for (const [key, entry] of oauthSessions.entries()) {
    if (entry.expiresAt <= now) oauthSessions.delete(key);
  }
  while (oauthSessions.size >= MAX_OAUTH_SESSIONS) {
    const oldestKey = oauthSessions.keys().next().value;
    if (!oldestKey) break;
    oauthSessions.delete(oldestKey);
  }
  oauthSessions.set(sessionId, {
    ...sessionPayload,
    expiresAt: now + OAUTH_SESSION_TTL_MS,
  });
}

function getOAuthSession(sessionId) {
  if (!sessionId || typeof sessionId !== 'string') return null;
  const entry = oauthSessions.get(sessionId);
  if (!entry) return null;
  if (entry.expiresAt <= Date.now()) {
    oauthSessions.delete(sessionId);
    return null;
  }
  return entry;
}

function deleteOAuthSession(sessionId) {
  if (sessionId) oauthSessions.delete(sessionId);
}

function renderOAuthCallbackHtml(success, errorMessage) {
  const payload = success
    ? { type: 'OAUTH_AUTH_SUCCESS' }
    : { type: 'OAUTH_AUTH_ERROR', error: errorMessage || 'Authentication failed' };
  const safeJson = JSON.stringify(payload).replace(/</g, '\\u003c');
  const statusText = success
    ? 'Facebook connection successful. This window will close automatically.'
    : 'Facebook connection failed. You can close this window and try again.';

  return `<!doctype html>
<html>
  <head><meta charset="utf-8" /><title>Facebook OAuth Callback</title></head>
  <body>
    <script>
      (function () {
        var msg = ${safeJson};
        if (window.opener) {
          window.opener.postMessage(msg, window.location.origin);
          window.close();
        } else {
          window.location.href = '/admin';
        }
      })();
    </script>
    <p>${statusText}</p>
  </body>
</html>`;
}

function sanitizePageForClient(row) {
  return {
    id: row.id,
    page_id: row.page_id,
    page_name: row.page_name,
    page_category: row.page_category || '',
    page_url: row.page_url || '',
    picture_url: row.picture_url || '',
    connection_type: row.connection_type || 'oauth',
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

function validateFacebookPageId(val) {
  if (typeof val !== 'string') return { error: 'Facebook Page ID is required.' };
  const trimmed = val.trim();
  if (!/^\d{4,30}$/.test(trimmed)) {
    return { error: 'Facebook Page ID must be a valid numeric ID (4 to 30 digits).' };
  }
  return { value: trimmed };
}

async function ensureFacebookSocialLink(pageId, pageName, pageUrl) {
  const safePageUrl = pageUrl ? validateUrl(pageUrl, false) : { error: 'no url' };
  const finalUrl = safePageUrl.value || `https://www.facebook.com/${pageId}`;
  const checkedUrl = validateUrl(finalUrl, false);
  if (checkedUrl.error) return null;

  if (!supabase) {
    const exists = memoryStore.socialLinks.some(
      (s) => s.platform.toLowerCase() === 'facebook' && s.url === checkedUrl.value
    );
    if (exists) return null;
    const created = {
      id: crypto.randomUUID(),
      platform: 'Facebook',
      label: pageName.slice(0, 80),
      url: checkedUrl.value,
      sort_order: 0,
      created_at: new Date().toISOString(),
    };
    memoryStore.socialLinks.push(created);
    return created;
  }

  try {
    const { data: existing, error: fetchErr } = await supabase
      .from('social_links')
      .select('id, platform, url')
      .eq('url', checkedUrl.value)
      .limit(1);
    if (fetchErr || (existing && existing.length > 0)) return null;

    const { data, error } = await supabase
      .from('social_links')
      .insert({
        platform: 'Facebook',
        label: pageName.slice(0, 80),
        url: checkedUrl.value,
        sort_order: 0,
      })
      .select()
      .single();
    if (error) return null;
    return data;
  } catch {
    return null;
  }
}

async function saveFacebookPageRecord(record) {
  if (!supabase) {
    const idx = memoryStore.facebookPages.findIndex((p) => p.page_id === record.page_id);
    const now = new Date().toISOString();
    if (idx !== -1) {
      memoryStore.facebookPages[idx] = { ...memoryStore.facebookPages[idx], ...record, updated_at: now };
      return { data: memoryStore.facebookPages[idx], schemaNeedsUpdate: false };
    }
    const created = { id: crypto.randomUUID(), ...record, created_at: now, updated_at: now };
    memoryStore.facebookPages.unshift(created);
    return { data: created, schemaNeedsUpdate: false };
  }

  const payload = { ...record, updated_at: new Date().toISOString() };
  const { data, error } = await supabase
    .from('facebook_pages')
    .upsert(payload, { onConflict: 'page_id' })
    .select('id, page_id, page_name, page_category, page_url, picture_url, connection_type, created_at, updated_at')
    .single();
  if (error) {
    if (isMissingTableError(error)) {
      const now = new Date().toISOString();
      const idx = memoryStore.facebookPages.findIndex((p) => p.page_id === record.page_id);
      if (idx !== -1) {
        memoryStore.facebookPages[idx] = { ...memoryStore.facebookPages[idx], ...record, updated_at: now };
        return { data: memoryStore.facebookPages[idx], schemaNeedsUpdate: true };
      }
      const created = { id: crypto.randomUUID(), ...record, created_at: now, updated_at: now };
      memoryStore.facebookPages.unshift(created);
      return { data: created, schemaNeedsUpdate: true };
    }
    throw error;
  }
  return { data, schemaNeedsUpdate: false };
}

// 1. OAuth authorization URL (sets browser-bound state nonce cookie)
app.get('/api/auth/url', requireAdmin, (_req, res) => {
  const { appId, appSecret } = getFacebookAppConfig();
  if (!appId || !appSecret) {
    return res.status(400).json({
      error:
        'FACEBOOK_APP_ID and FACEBOOK_APP_SECRET are not set in Settings > Secrets yet. Add them to use popup login, or connect your Page directly below using your Page ID & Page Access Token.',
    });
  }

  const { state, nonce } = createOAuthState();
  res.cookie(STATE_COOKIE_NAME, nonce, {
    ...STATE_COOKIE_BASE,
    maxAge: OAUTH_STATE_TTL_MS,
  });

  const params = new URLSearchParams({
    client_id: appId,
    redirect_uri: getRedirectUri('/auth/callback'),
    response_type: 'code',
    scope: 'pages_show_list,pages_read_engagement,pages_manage_posts',
    state,
  });
  return res.json({ url: `https://www.facebook.com/${FB_GRAPH_VERSION}/dialog/oauth?${params.toString()}` });
});

// 2. OAuth callback handler (registered with and without trailing slash)
app.get(['/auth/callback', '/auth/callback/'], async (req, res) => {
  const error = typeof req.query['error'] === 'string' ? req.query['error'] : undefined;
  const errorDesc =
    typeof req.query['error_description'] === 'string' ? req.query['error_description'] : undefined;
  const code = typeof req.query['code'] === 'string' ? req.query['code'] : undefined;
  const state = typeof req.query['state'] === 'string' ? req.query['state'] : undefined;
  const stateNonce = req.cookies?.[STATE_COOKIE_NAME];

  res.clearCookie(STATE_COOKIE_NAME, STATE_COOKIE_BASE);

  if (error || !code || !consumeOAuthState(state, stateNonce)) {
    return res
      .status(400)
      .type('html')
      .send(renderOAuthCallbackHtml(false, errorDesc || error || 'Invalid or expired OAuth state'));
  }

  const { appId, appSecret } = getFacebookAppConfig();
  if (!appId || !appSecret) {
    return res
      .status(500)
      .type('html')
      .send(renderOAuthCallbackHtml(false, 'Facebook App credentials are not configured on the server.'));
  }

  try {
    const tokenResp = await fetch(`https://graph.facebook.com/${FB_GRAPH_VERSION}/oauth/access_token`, {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: new URLSearchParams({
        client_id: appId,
        client_secret: appSecret,
        redirect_uri: getRedirectUri('/auth/callback'),
        code,
      }),
    });

    const tokenData = await tokenResp.json().catch(() => ({}));
    if (!tokenResp.ok || !tokenData.access_token) {
      throw new Error(tokenData?.error?.message || 'Facebook token exchange failed.');
    }

    let userToken = tokenData.access_token;
    try {
      const longUrl = new URL(`https://graph.facebook.com/${FB_GRAPH_VERSION}/oauth/access_token`);
      longUrl.searchParams.set('grant_type', 'fb_exchange_token');
      longUrl.searchParams.set('client_id', appId);
      longUrl.searchParams.set('client_secret', appSecret);
      longUrl.searchParams.set('fb_exchange_token', userToken);
      const longResp = await fetch(longUrl);
      const longData = await longResp.json().catch(() => ({}));
      if (longResp.ok && longData.access_token) {
        userToken = longData.access_token;
      }
    } catch {
      // Keep short-lived token if long-lived exchange fails
    }

    const [meResp, accountsResp] = await Promise.all([
      fetch(`https://graph.facebook.com/${FB_GRAPH_VERSION}/me?fields=id,name`, {
        headers: { Authorization: `Bearer ${userToken}` },
      }),
      fetch(
        `https://graph.facebook.com/${FB_GRAPH_VERSION}/me/accounts?fields=id,name,category,link,access_token,picture{url}&limit=100`,
        { headers: { Authorization: `Bearer ${userToken}` } }
      ),
    ]);

    const meData = await meResp.json().catch(() => ({}));
    const accountsData = await accountsResp.json().catch(() => ({}));
    if (!accountsResp.ok) {
      throw new Error(accountsData?.error?.message || 'Could not load managed Facebook Pages.');
    }

    const pages = Array.isArray(accountsData.data)
      ? accountsData.data
          .filter((p) => p && typeof p.id === 'string' && typeof p.access_token === 'string')
          .map((p) => ({
            id: p.id,
            name: String(p.name || 'Facebook Page'),
            category: String(p.category || ''),
            link: String(p.link || `https://www.facebook.com/${p.id}`),
            pictureUrl: String(p.picture?.data?.url || ''),
            access_token: p.access_token,
          }))
      : [];

    const sessionId = crypto.randomBytes(32).toString('hex');
    saveOAuthSession(sessionId, {
      userId: String(meData.id || ''),
      userName: String(meData.name || 'Facebook Account'),
      userAccessToken: userToken,
      pages,
    });

    res.cookie(SESSION_COOKIE_NAME, sessionId, {
      ...BASE_COOKIE_OPTIONS,
      maxAge: OAUTH_SESSION_TTL_MS,
    });
    return res.type('html').send(renderOAuthCallbackHtml(true));
  } catch (err) {
    console.error('[Server] Facebook OAuth callback error:', err?.message || err);
    return res
      .status(500)
      .type('html')
      .send(renderOAuthCallbackHtml(false, err?.message || 'Facebook token exchange failed.'));
  }
});

// 3. OAuth connection status (returns safe metadata only — no tokens)
app.get('/api/auth/status', requireAdmin, (req, res) => {
  const { appId, appSecret } = getFacebookAppConfig();
  const sid = req.cookies?.[SESSION_COOKIE_NAME];
  const session = getOAuthSession(sid);
  return res.json({
    oauthConfigured: Boolean(appId && appSecret),
    connected: Boolean(session),
    userName: session?.userName || '',
    availablePages: (session?.pages || []).map((p) => ({
      page_id: p.id,
      page_name: p.name,
      page_category: p.category,
      page_url: p.link,
      picture_url: p.pictureUrl,
    })),
  });
});

// 4. OAuth logout (CSRF Origin check required on SameSite=None cookie mutation)
app.post('/api/auth/logout', requireAdmin, (req, res) => {
  if (!isAllowedRequestOrigin(req)) {
    return res.status(403).json({ error: 'Forbidden origin' });
  }
  const sid = req.cookies?.[SESSION_COOKIE_NAME];
  deleteOAuthSession(sid);
  res.clearCookie(SESSION_COOKIE_NAME, BASE_COOKIE_OPTIONS);
  return res.json({ ok: true });
});

// 5. List connected Facebook Pages (omits page_access_token)
app.get('/api/admin/facebook/pages', requireAdmin, async (_req, res) => {
  if (!supabase) {
    return res.json({
      pages: memoryStore.facebookPages.map(sanitizePageForClient),
      schemaNeedsUpdate: false,
    });
  }

  try {
    const { data, error } = await supabase
      .from('facebook_pages')
      .select('id, page_id, page_name, page_category, page_url, picture_url, connection_type, created_at, updated_at')
      .order('created_at', { ascending: false });

    if (error) {
      if (isMissingTableError(error)) {
        return res.json({
          pages: memoryStore.facebookPages.map(sanitizePageForClient),
          schemaNeedsUpdate: true,
        });
      }
      return handleStorageError(res, error, 'Failed to load Facebook Pages.');
    }
    return res.json({
      pages: (data || []).map(sanitizePageForClient),
      schemaNeedsUpdate: false,
    });
  } catch (error) {
    return handleStorageError(res, error, 'Failed to load Facebook Pages.');
  }
});

// 6. Add a Facebook Page from the active OAuth session
app.post('/api/admin/facebook/pages/from-oauth', requireAdmin, async (req, res) => {
  if (!isAllowedRequestOrigin(req)) {
    return res.status(403).json({ error: 'Forbidden origin' });
  }
  const sid = req.cookies?.[SESSION_COOKIE_NAME];
  const session = getOAuthSession(sid);
  if (!session) {
    return res.status(401).json({ error: 'Your Facebook OAuth session expired. Click Connect Facebook Account again.' });
  }

  const pageIdCheck = validateFacebookPageId(req.body?.page_id);
  if (pageIdCheck.error) return res.status(400).json({ error: pageIdCheck.error });

  const matched = (session.pages || []).find((p) => p.id === pageIdCheck.value);
  if (!matched) {
    return res.status(404).json({ error: 'Selected Facebook Page was not found in your authorized Pages.' });
  }

  try {
    const saved = await saveFacebookPageRecord({
      page_id: matched.id,
      page_name: matched.name,
      page_category: matched.category || '',
      page_url: matched.link || `https://www.facebook.com/${matched.id}`,
      picture_url: matched.pictureUrl || '',
      page_access_token: matched.access_token,
      connection_type: 'oauth',
    });

    let addedSocialLink = null;
    if (req.body?.addToMenuBar !== false) {
      addedSocialLink = await ensureFacebookSocialLink(matched.id, matched.name, matched.link || `https://www.facebook.com/${matched.id}`);
    }

    return res.status(201).json({
      page: sanitizePageForClient(saved.data),
      addedSocialLink,
      schemaNeedsUpdate: saved.schemaNeedsUpdate,
    });
  } catch (error) {
    return handleStorageError(res, error, 'Failed to save Facebook Page.');
  }
});

// 7. Add a Facebook Page directly using Page ID + Page Access Token (verified server-side)
app.post('/api/admin/facebook/pages', requireAdmin, async (req, res) => {
  const pageIdCheck = validateFacebookPageId(req.body?.page_id);
  if (pageIdCheck.error) return res.status(400).json({ error: pageIdCheck.error });

  const rawToken = typeof req.body?.page_access_token === 'string' ? req.body.page_access_token.trim() : '';
  if (!rawToken || rawToken.length < 15 || rawToken.length > 1024 || /\s/.test(rawToken)) {
    return res.status(400).json({ error: 'Please provide a valid Facebook Page Access Token.' });
  }

  try {
    const verifyResp = await fetch(
      `https://graph.facebook.com/${FB_GRAPH_VERSION}/${pageIdCheck.value}?fields=id,name,category,link,picture{url}`,
      { headers: { Authorization: `Bearer ${rawToken}` } }
    );
    const fbPage = await verifyResp.json().catch(() => ({}));
    if (!verifyResp.ok || !fbPage.id) {
      return res.status(400).json({
        error: fbPage?.error?.message || 'Facebook rejected that Page ID or Access Token. Confirm the token has pages_manage_posts permission.',
      });
    }

    const pageUrl = fbPage.link || `https://www.facebook.com/${fbPage.id}`;
    const saved = await saveFacebookPageRecord({
      page_id: String(fbPage.id),
      page_name: String(fbPage.name || 'Facebook Page'),
      page_category: String(fbPage.category || ''),
      page_url: String(pageUrl),
      picture_url: String(fbPage.picture?.data?.url || ''),
      page_access_token: rawToken,
      connection_type: 'token',
    });

    let addedSocialLink = null;
    if (req.body?.addToMenuBar !== false) {
      addedSocialLink = await ensureFacebookSocialLink(String(fbPage.id), String(fbPage.name || 'Facebook'), pageUrl);
    }

    return res.status(201).json({
      page: sanitizePageForClient(saved.data),
      addedSocialLink,
      schemaNeedsUpdate: saved.schemaNeedsUpdate,
    });
  } catch (error) {
    console.error('[Server] Facebook Page verification failed:', error?.message || error);
    return res.status(502).json({ error: 'Could not reach Facebook Graph API to verify this Page.' });
  }
});

// 8. Remove a connected Facebook Page
app.delete('/api/admin/facebook/pages/:id', requireAdmin, async (req, res) => {
  const id = req.params.id;
  if (!id || id.length > 80) return res.status(400).json({ error: 'Invalid page ID.' });

  if (!supabase) {
    memoryStore.facebookPages = memoryStore.facebookPages.filter((p) => p.id !== id);
    return res.json({ ok: true });
  }

  try {
    const { error } = await supabase.from('facebook_pages').delete().eq('id', id);
    if (error) {
      if (isMissingTableError(error)) {
        memoryStore.facebookPages = memoryStore.facebookPages.filter((p) => p.id !== id);
        return res.json({ ok: true });
      }
      return handleStorageError(res, error, 'Failed to remove Facebook Page.');
    }
    memoryStore.facebookPages = memoryStore.facebookPages.filter((p) => p.id !== id);
    return res.json({ ok: true });
  } catch (error) {
    return handleStorageError(res, error, 'Failed to remove Facebook Page.');
  }
});

async function getStoredFacebookPageWithToken(pageId) {
  if (supabase) {
    const { data, error } = await supabase
      .from('facebook_pages')
      .select('id, page_id, page_name, page_access_token')
      .eq('page_id', pageId)
      .maybeSingle();
    if (!error && data) return data;
    if (error && !isMissingTableError(error)) throw error;
  }
  return memoryStore.facebookPages.find((p) => p.page_id === pageId) || null;
}

// 9. Publish directly to a connected Facebook Page
app.post('/api/admin/facebook/publish', requireAdmin, async (req, res) => {
  const b = req.body || {};
  const pageIdCheck = validateFacebookPageId(b.page_id);
  if (pageIdCheck.error) return res.status(400).json({ error: pageIdCheck.error });

  const messageCheck = cleanStr(b.message, 5000, false);
  if (messageCheck.error) return res.status(400).json({ error: messageCheck.error });

  const hasLink = typeof b.link === 'string' && b.link.trim().length > 0;
  const linkCheck = hasLink ? validateUrl(b.link, false) : { value: '' };
  if (linkCheck.error) return res.status(400).json({ error: `Link: ${linkCheck.error}` });

  const hasImgUrl = typeof b.image_url === 'string' && b.image_url.trim().length > 0;
  const imgUrlCheck = hasImgUrl ? validateUrl(b.image_url, true) : { value: '' };
  if (imgUrlCheck.error) return res.status(400).json({ error: `Image URL: ${imgUrlCheck.error}` });

  const hasBase64 = typeof b.image_base64 === 'string' && b.image_base64.trim().length > 0;
  if (!messageCheck.value && !linkCheck.value && !imgUrlCheck.value && !hasBase64) {
    return res.status(400).json({ error: 'Write a post message or attach a flyer/photo before posting.' });
  }

  try {
    const page = await getStoredFacebookPageWithToken(pageIdCheck.value);
    if (!page || !page.page_access_token) {
      return res.status(404).json({ error: 'That Facebook Page is not connected. Add it in Social Media first.' });
    }

    // Prepare binary image buffer when posting a flyer or local asset directly
    let imageUpload = null;
    if (hasBase64) {
      const allowedMimes = {
        'image/jpeg': 'jpg',
        'image/png': 'png',
        'image/webp': 'webp',
        'image/gif': 'gif',
      };
      const mimeType = typeof b.image_mime === 'string' ? b.image_mime : 'image/jpeg';
      if (!allowedMimes[mimeType]) {
        return res.status(400).json({ error: 'Unsupported flyer image format.' });
      }
      const buf = Buffer.from(b.image_base64, 'base64');
      if (buf.length === 0 || buf.length > 4 * 1024 * 1024 || !detectImageMagic(buf, mimeType)) {
        return res.status(400).json({ error: 'Invalid flyer image payload.' });
      }
      imageUpload = { buffer: buf, mimeType, filename: `flyer.${allowedMimes[mimeType]}` };
    } else if (imgUrlCheck.value.startsWith('/assets/images/')) {
      const filePart = imgUrlCheck.value.slice('/assets/images/'.length);
      const resolved = path.resolve(assetsImagesDir, filePart);
      if (!resolved.startsWith(assetsImagesDir + path.sep)) {
        return res.status(400).json({ error: 'Invalid asset path.' });
      }
      const buf = await fs.readFile(resolved);
      const ext = path.extname(resolved).toLowerCase();
      const mimeType = ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : 'image/jpeg';
      imageUpload = { buffer: buf, mimeType, filename: path.basename(resolved) };
    } else if (imgUrlCheck.value.startsWith('/api/media/')) {
      const mediaId = imgUrlCheck.value.slice('/api/media/'.length);
      const entry = memoryStore.media.get(mediaId);
      if (!entry) {
        return res.status(404).json({ error: 'Attached uploaded image was not found. Re-upload or regenerate the flyer.' });
      }
      imageUpload = { buffer: entry.buffer, mimeType: entry.mimeType, filename: mediaId };
    }

    let fbResp;
    if (imageUpload) {
      const form = new FormData();
      if (messageCheck.value) form.append('caption', messageCheck.value);
      form.append('published', 'true');
      form.append('source', new Blob([imageUpload.buffer], { type: imageUpload.mimeType }), imageUpload.filename);
      fbResp = await fetch(`https://graph.facebook.com/${FB_GRAPH_VERSION}/${page.page_id}/photos`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${page.page_access_token}` },
        body: form,
      });
    } else if (imgUrlCheck.value) {
      const params = new URLSearchParams({
        url: imgUrlCheck.value,
        published: 'true',
      });
      if (messageCheck.value) params.set('caption', messageCheck.value);
      fbResp = await fetch(`https://graph.facebook.com/${FB_GRAPH_VERSION}/${page.page_id}/photos`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${page.page_access_token}`,
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: params,
      });
    } else {
      const params = new URLSearchParams();
      if (messageCheck.value) params.set('message', messageCheck.value);
      if (linkCheck.value) params.set('link', linkCheck.value);
      fbResp = await fetch(`https://graph.facebook.com/${FB_GRAPH_VERSION}/${page.page_id}/feed`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${page.page_access_token}`,
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: params,
      });
    }

    const fbData = await fbResp.json().catch(() => ({}));
    if (!fbResp.ok || fbData.error) {
      const fbError = fbData?.error;
      const deprecatedPermission =
        fbError?.code === 200 ||
        /publish_actions|pages_manage_posts/i.test(String(fbError?.message || ''));
      if (deprecatedPermission) {
        return res.status(403).json({
          error:
            'Facebook rejected Page publishing. publish_actions is deprecated and no longer usable. Reconnect the Page with pages_manage_posts, complete Meta App Review for pages_manage_posts, switch the Meta App to Live mode, and reconnect this Facebook Page.',
        });
      }
      return res.status(400).json({
        error: fbError?.message || 'Facebook rejected the post. Verify the Page token and its publishing permission.',
      });
    }

    const postId = String(fbData.post_id || fbData.id || '');
    return res.status(201).json({
      ok: true,
      page_name: page.page_name,
      post_id: postId,
      post_url: postId ? `https://www.facebook.com/${postId}` : `https://www.facebook.com/${page.page_id}`,
    });
  } catch (error) {
    console.error('[Server] Facebook publish failed:', error?.message || error);
    return res.status(502).json({ error: 'Unable to publish to Facebook right now.' });
  }
});

// Admin Portal route
app.get('/api/admin/documentation.pdf', requireAdmin, (_req, res) => {
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', 'attachment; filename="sophie-adventure-website-documentation.pdf"');
  res.setHeader('Cache-Control', 'no-store');

  const doc = new PDFDocument({ size: 'A4', margin: 48, info: {
    Title: 'Sophie Adventure Website Documentation',
    Author: 'Sophie Adventure',
    Subject: 'Website administration and public feature guide',
  } });
  doc.pipe(res);

  doc.fillColor('#17203a').fontSize(24).text('Sophie Adventure', { continued: false });
  doc.fillColor('#b81f34').fontSize(15).text('Website Documentation');
  doc.moveDown();
  doc.fillColor('#545d75').fontSize(10).text(`Generated: ${new Date().toLocaleString('en-GB', { timeZone: 'Africa/Nairobi' })} (EAT)`);
  doc.moveDown(1.5);

  const section = (title, paragraphs) => {
    doc.addPage();
    doc.fillColor('#17203a').fontSize(17).text(title);
    doc.moveDown(0.7);
    doc.fillColor('#30384a').fontSize(11);
    for (const paragraph of paragraphs) {
      doc.text(paragraph, { align: 'left', lineGap: 4 });
      doc.moveDown(0.55);
    }
  };

  section('Website Overview', [
    'Sophie Adventure is a public safari and tour website for displaying Kenyan destinations, gallery moments, adverts, trends, contact information, and visitor enquiries.',
    'The public website is located at /. It includes tour discovery, filters and search, a trip planner, WhatsApp and email booking links, social links, and a visitor-facing map of Africa.',
    'The protected administration portal is located at /admin. Only the authorized administrator can access editing and download features.',
  ]);

  section('Public Website Features', [
    'Tour and destination browsing: visitors can search tours, filter categories, view tour details, and select a tour in the trip planner.',
    'Gallery: published gallery items appear as photo cards and open in a lightbox.',
    'Adverts and Kenya Tour Trends: public advert and trend content can be published or kept inactive by the administrator.',
    'Trip planner: visitors enter name, tour, arrival date, number of days and travellers, and notes. The summary can be sent by WhatsApp, email, or copied.',
    'Contact and consent: the site shows configured phone numbers, email, location, operating hours, and social links. Booking consent is required before sharing trip details.',
    'Policy pages: the footer and booking area provide privacy, consent, cookie, terms, store policy, FAQ, ODPC, and other legal guidance links.',
  ]);

  section('Admin Portal Features', [
    'Gallery: add, edit, upload, preview, and delete gallery photographs.',
    'Site Contents and Tours: edit brand text, hero content, tour headings, tour cards, and public contact details.',
    'Adverts: create, edit, activate, and remove promotional offers.',
    'Kenya Tour Trends: publish and manage informational travel updates.',
    'Flyer and Post Studio: design downloadable promotional images and generate platform-ready social posts.',
    'Visitor Neck Card: enter visitor details and optionally attach a photo, preview the card, and download a 1080 x 1500 PNG.',
    'Facebook: connect a Facebook Page and publish directly from the studio where configured.',
  ]);

  section('Administration and Security', [
    'The administration portal requires the configured administrator email and password.',
    'Admin mutations require an authenticated server session. Public visitors cannot edit website content or download protected admin-only documents.',
    'The admin setup route is disabled. Never share the password or place it in public HTML, public JavaScript, or image metadata.',
    'Sign out after each session on a shared device. Admin credentials and API keys should remain in server environment variables.',
  ]);

  section('Visitor Neck Card Procedure', [
    'Open the Admin Portal and select Visitor Card.',
    'Enter the visitor name, pass or booking ID, visit date, tour or group, guide, nationality, and emergency contact.',
    'Optionally upload a visitor photograph.',
    'Review the 1080 x 1500 preview and download it as a PNG for printing or laminating.',
  ]);

  section('Deployment and Maintenance', [
    'Run the application from sophie-main with npm run start or an approved hosting process.',
    'Configure SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY for persistent content storage.',
    'Configure PUBLIC_SITE_URL to define the canonical absolute sitemap and robots URLs.',
    'Run supabase/schema.sql in Supabase SQL Editor when setting up or updating database tables.',
    'Build validation: npm run build.',
    'Public crawler files are available at /robots.txt and /sitemap.xml.',
  ]);

  section('Contact and Hosting Details', [
    'Brand: Sophie Adventure',
    'Email: sophie.nganga22@gmail.com',
    'Location: Hell\'s Gate National Park, Naivasha, Kenya',
    'The public and admin layouts should be tested on mobile and desktop after updates.',
  ]);

  doc.end();
});

app.get('/admin', (_req, res) => {
  res.sendFile(path.join(staticDir, 'admin.html'));
});

app.use((_req, res) => {
  res.sendFile(path.join(staticDir, 'index.html'));
});

const server = app.listen(PORT, '0.0.0.0', () => {
  console.log(`Server listening on http://0.0.0.0:${PORT}`);
  if (hasSupabase) {
    void syncPublicSnapshot();
  }
});

server.on('error', (err) => {
  if (err.code === 'EADDRINUSE') {
    console.warn(`[Server] Port ${PORT} is already in use.`);
  } else {
    console.error('[Server] Unhandled server error:', err);
  }
});
