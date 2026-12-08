# LightB4g

LightB4g is a lightweight real-time messenger built with vanilla JavaScript and Supabase.

## Features
- Email/password registration and login
- Optional email-free guest sign-in (requires Anonymous Sign-Ins enabled in Supabase; guest accounts are tied to the current browser and cannot be recovered after sign-out or browser-data loss)
- User profiles and one-to-one messaging
- Realtime message updates
- Profile settings, email confirmation resend, password update
- Admin overview gated by the database `is_lightb4g_admin()` function
- Responsive dark interface

## Deploy
Publish the repository root on Netlify. Build command: none. Publish directory: `.`.

## Supabase
The frontend uses only the Supabase publishable key. Never add a service-role or secret key to browser code. Configure Auth email confirmation and the site's production URL / redirect URLs in Supabase Auth settings.

The existing database schema is expected to contain `profiles`, `messages`, `lightb4g_wallets`, `lightb4g_admins`, and `lightb4g_admin_events`. Row Level Security must remain enabled. The admin function is checked server-side through Supabase RPC.
