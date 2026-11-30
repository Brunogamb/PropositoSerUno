import type { APIRoute } from 'astro';
import type { AstroCookies } from 'astro';
import { getSupabaseClient } from '../../../lib/supabase';
import {
    getSupabaseAdmin,
    isAdminEmail,
    isAdminSessionVerified,
} from '../../../lib/supabaseAdmin';

export const prerender = false;

async function verifyAdmin(cookies: AstroCookies) {
    const accessToken = cookies.get('sb-access-token')?.value;
    const adminPinCookie = cookies.get('psu-admin-verified')?.value;

    if (!accessToken || !adminPinCookie) return null;

    const supabase = getSupabaseClient();
    const { data, error } = await supabase.auth.getUser(accessToken);
    if (error || !data.user || !isAdminEmail(data.user.email)) {
        return null;
    }

    if (!isAdminSessionVerified(data.user.id, adminPinCookie)) {
        return null;
    }

    return data.user;
}

export const GET: APIRoute = async ({ cookies }) => {
    const adminUser = await verifyAdmin(cookies);
    if (!adminUser) {
        return new Response(JSON.stringify({ error: 'No autorizado' }), { status: 401 });
    }

    try {
        const supabaseAdmin = getSupabaseAdmin();
        const { data, error } = await supabaseAdmin.auth.admin.listUsers({
            page: 1,
            perPage: 500,
        });

        if (error) throw error;

        const users = (data.users || [])
            .map((u) => ({
                id: u.id,
                email: u.email,
                created_at: u.created_at,
                last_sign_in_at: u.last_sign_in_at,
            }))
            .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());

        return new Response(JSON.stringify({ users }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
        });
    } catch (err: any) {
        return new Response(JSON.stringify({ error: err.message || 'Error listando usuarios' }), { status: 500 });
    }
};

export const POST: APIRoute = async ({ request, cookies }) => {
    const adminUser = await verifyAdmin(cookies);
    if (!adminUser) {
        return new Response(JSON.stringify({ error: 'No autorizado' }), { status: 401 });
    }

    try {
        const body = await request.json();
        const action = body.action || 'create';
        const supabaseAdmin = getSupabaseAdmin();

        if (action === 'create') {
            const email = String(body.email || '').trim().toLowerCase();
            const password = String(body.password || '').trim();

            if (!email || !password) {
                return new Response(JSON.stringify({ error: 'Completá el correo y la clave única.' }), { status: 400 });
            }
            if (password.length < 6) {
                return new Response(JSON.stringify({ error: 'La clave debe tener al menos 6 caracteres.' }), { status: 400 });
            }

            const { data, error } = await supabaseAdmin.auth.admin.createUser({
                email,
                password,
                email_confirm: true,
            });

            if (error) {
                const msg = error.message.includes('already been registered')
                    ? 'Ese correo ya está registrado.'
                    : error.message;
                return new Response(JSON.stringify({ error: msg }), { status: 400 });
            }

            if (data.user?.id) {
                await supabaseAdmin.auth.admin.updateUserById(data.user.id, {
                    email_confirm: true,
                    password,
                });
            }

            return new Response(JSON.stringify({ user: data.user }), {
                status: 200,
                headers: { 'Content-Type': 'application/json' },
            });
        }

        if (action === 'update_password') {
            const userId = String(body.userId || '');
            const password = String(body.password || '').trim();

            if (!userId || password.length < 6) {
                return new Response(JSON.stringify({ error: 'La nueva clave debe tener al menos 6 caracteres.' }), { status: 400 });
            }

            const { error } = await supabaseAdmin.auth.admin.updateUserById(userId, { password });
            if (error) throw error;

            return new Response(JSON.stringify({ ok: true }), { status: 200 });
        }

        if (action === 'delete') {
            const userId = String(body.userId || '');
            if (!userId) {
                return new Response(JSON.stringify({ error: 'Falta ID de usuario' }), { status: 400 });
            }
            if (userId === adminUser.id) {
                return new Response(JSON.stringify({ error: 'No podés eliminar tu propia cuenta administradora.' }), { status: 400 });
            }

            const { error } = await supabaseAdmin.auth.admin.deleteUser(userId);
            if (error) throw error;

            return new Response(JSON.stringify({ ok: true }), { status: 200 });
        }

        return new Response(JSON.stringify({ error: 'Acción no válida' }), { status: 400 });
    } catch (err: any) {
        return new Response(JSON.stringify({ error: err.message || 'Error en la operación' }), { status: 500 });
    }
};