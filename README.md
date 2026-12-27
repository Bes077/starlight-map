# Starlight Map

A minimalist, dark-mode social night sky where users drop thoughts as fading stars and trace quiet constellations through 1-on-1 conversations.

## Tech Stack
- **React (Vite)** + **Tailwind CSS v4**
- **Supabase** (`@supabase/supabase-js`) for Auth, PostgreSQL, Row Level Security, and Realtime
- **Lucide React** for minimalist icons

## Project Structure
- `src/components/SkyMap.jsx` — Interactive full-screen HTML5 Canvas night sky with pan/zoom, twinkling parallax starfield, 72-hour star decay, and glowing constellation lines
- `src/components/AuthModal.jsx` — Email/Password Sign Up & Log In modal
- `src/components/ProfileModal.jsx` — First-login & editable profile (`username`, 5 soft pastel `star_color` choices, optional `mood_tag`)
- `src/components/DropStarModal.jsx` — Thought composer (280 char max) with rolling 24-hour 3-star daily limit indicator
- `src/components/StarPopover.jsx` — Star detail popover with fade countdown and single "Spark / Reply" action
- `src/components/ChatDrawer.jsx` — Signals / Connections drawer and real-time 1-on-1 chat with Block / Report action
- `src/components/SponsorBadge.jsx` — Subtle, dismissible corner sponsor placeholder slot
- `src/lib/supabase.js` — Supabase client initialization
- `src/lib/constants.js` — Color palette, 72-hour decay math, and time formatting helpers
- `supabase/schema.sql` — Complete PostgreSQL schema, rolling 24-hour trigger, RLS policies, and Realtime publication

## Setup
1. Install dependencies:
   ```bash
   npm install
   ```
2. Run [`supabase/schema.sql`](supabase/schema.sql) in your Supabase project's **SQL Editor** to create the `profiles`, `stars`, `connections`, `messages`, and `reports` tables, RLS policies, rolling 24-hour 3-star trigger, and Realtime publication.
3. Verify your `.env` file (copied from `.env.example`):
   ```env
   VITE_SUPABASE_URL=https://your-project-ref.supabase.co
   VITE_SUPABASE_ANON_KEY=your-supabase-anon-or-publishable-key
   ```
   *(The base project URL without `/rest/v1/` is expected; the client also strips `/rest/v1/` automatically if pasted.)*
4. Start the development server:
   ```bash
   npm run dev
   ```
