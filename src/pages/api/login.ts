import type { APIRoute } from 'astro';
import { getSupabaseClient } from '../../lib/supabase';
import { isAdminEmail, createAdminSessionSignature } from '../../lib/supabaseAdmin';

export const prerender = false;

export const POST: APIRoute = async ({ request, cookies }) => {
    try {
        const body = await request.json();
        const email = String(body.email || '').trim().toLowerCase();
        const password = String(body.password || '').trim();

        if (!email || !password) {
            return new Response(JSON.stringify({ error: 'Completá email y contraseña.' }), {
                status: 400,
                headers: { 'Content-Type': 'application/json' },
            });
        }

        const supabase = getSupabaseClient();
        const { data, error } = await supabase.auth.signInWithPassword({ email, password });

        if (error || !data.session || !data.user) {
            return new Response(JSON.stringify({ error: 'Credenciales inválidas.' }), {
                status: 401,
                headers: { 'Content-Type': 'application/json' },
            });
        }

        const isProd = import.meta.env.PROD;

        cookies.set('sb-access-token', data.session.access_token, {
            path: '/',
            httpOnly: true,
            secure: isProd,
            sameSite: 'lax',
            maxAge: 60 * 60,
        });

        cookies.set('sb-refresh-token', data.session.refresh_token, {
            path: '/',
            httpOnly: true,
            secure: isProd,
            sameSite: 'lax',
            maxAge: 60 * 60 * 24 * 7,
        });

        cookies.set('psu-logged', '1', {
            path: '/',
            httpOnly: false,
            secure: isProd,
            sameSite: 'lax',
            maxAge: 60 * 60 * 24 * 7,
        });

        const isAdmin = isAdminEmail(data.user.email);

        if (isAdmin) {
            const signature = createAdminSessionSignature(data.user.id);
            cookies.set('psu-admin-verified', signature, {
                path: '/',
                httpOnly: true,
                secure: isProd,
                sameSite: 'lax',
                maxAge: 60 * 60 * 24 * 7,
            });
        } else {
            cookies.delete('psu-admin-verified', { path: '/' });
        }

        return new Response(
            JSON.stringify({
                ok: true,
                redirectTo: isAdmin ? '/admin' : '/material-de-estudio',
            }),
            {
                status: 200,
                headers: { 'Content-Type': 'application/json' },
            }
        );
    } catch (err) {
        console.error('Error en /api/login:', err);
        return new Response(JSON.stringify({ error: 'Error interno al iniciar sesión.' }), {
            status: 500,
            headers: { 'Content-Type': 'application/json' },
        });
    }
};