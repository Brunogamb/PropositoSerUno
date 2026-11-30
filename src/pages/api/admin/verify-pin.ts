import type { APIRoute } from 'astro';
import { getSupabaseClient } from '../../../lib/supabase';
import {
    isAdminEmail,
    verifyMasterPin,
    createAdminSessionSignature,
} from '../../../lib/supabaseAdmin';

export const prerender = false;

export const POST: APIRoute = async ({ request, cookies }) => {
    const accessToken = cookies.get('sb-access-token')?.value;
    if (!accessToken) {
        return new Response(JSON.stringify({ error: 'No autorizado' }), { status: 401 });
    }

    const supabase = getSupabaseClient();
    const { data, error } = await supabase.auth.getUser(accessToken);

    if (error || !data.user || !isAdminEmail(data.user.email)) {
        return new Response(JSON.stringify({ error: 'No autorizado' }), { status: 403 });
    }

    try {
        const body = await request.json();
        const pin = String(body.pin || '');

        if (!verifyMasterPin(pin)) {
            await new Promise((r) => setTimeout(r, 800));
            return new Response(JSON.stringify({ error: 'Clave maestra incorrecta.' }), { status: 401 });
        }

        const signature = createAdminSessionSignature(data.user.id);

        cookies.set('psu-admin-verified', signature, {
            path: '/',
            httpOnly: true,
            secure: import.meta.env.PROD,
            sameSite: 'strict',
            maxAge: 60 * 60 * 2,
        });

        return new Response(JSON.stringify({ ok: true }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
        });
    } catch {
        return new Response(JSON.stringify({ error: 'Solicitud inválida' }), { status: 400 });
    }
};