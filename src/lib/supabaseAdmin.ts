import { createClient } from '@supabase/supabase-js';
import crypto from 'node:crypto';

const supabaseUrl = import.meta.env.PUBLIC_SUPABASE_URL;
const serviceRoleKey = import.meta.env.SUPABASE_SERVICE_ROLE_KEY;

export function getSupabaseAdmin() {
    if (!supabaseUrl || !serviceRoleKey) {
        throw new Error('Faltan PUBLIC_SUPABASE_URL o SUPABASE_SERVICE_ROLE_KEY');
    }
    return createClient(supabaseUrl, serviceRoleKey, {
        auth: {
            autoRefreshToken: false,
            persistSession: false,
        },
    });
}

export function isAdminEmail(email?: string | null): boolean {
    if (!email) return false;
    const rawList = import.meta.env.ADMIN_EMAILS || '';
    const allowed = rawList
        .split(',')
        .map((e: string) => e.trim().toLowerCase())
        .filter(Boolean);
    return allowed.includes(email.trim().toLowerCase());
}

export function verifyMasterPin(inputPin: string): boolean {
    const masterPin = import.meta.env.ADMIN_MASTER_PIN;
    if (!masterPin || !inputPin) return false;

    const a = Buffer.from(inputPin.trim());
    const b = Buffer.from(masterPin.trim());
    if (a.length !== b.length) return false;

    return crypto.timingSafeEqual(a, b);
}

export function createAdminSessionSignature(userId: string): string {
    const secret = import.meta.env.ADMIN_MASTER_PIN || serviceRoleKey || 'fallback-secret';
    return crypto.createHmac('sha256', secret).update(userId).digest('hex');
}

export function isAdminSessionVerified(userId: string, cookieValue?: string): boolean {
    if (!userId || !cookieValue) return false;
    const expected = createAdminSessionSignature(userId);
    const a = Buffer.from(cookieValue);
    const b = Buffer.from(expected);
    if (a.length !== b.length) return false;
    return crypto.timingSafeEqual(a, b);
}