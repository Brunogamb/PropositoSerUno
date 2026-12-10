import type { APIRoute } from 'astro';
import { Resend } from 'resend';
import { getSupabaseClient } from '../../lib/supabase';
import { getSupabaseAdmin, isAdminEmail } from '../../lib/supabaseAdmin';

export const prerender = false;

const adminEmail = 'administracion@propositoseruno.com';
const sender = 'Propósito Ser Uno <administracion@propositoseruno.com>';

const escapeHtml = (value: string) =>
    value.replace(/[&<>'"]/g, (character) => ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        "'": '&#39;',
        '"': '&quot;',
    })[character] ?? character);

function cancellationEmailHtml(eyebrow: string, title: string, message: string, details: string) {
    return `
        <div style="margin: 0; padding: 32px 16px; background-color: #f7f4ef; color: #260090; font-family: Arial, Helvetica, sans-serif;">
            <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="max-width: 680px; margin: 0 auto; background-color: #ffffff; border: 1px solid #e8e1d9; border-radius: 8px; overflow: hidden;">
                <tr>
                    <td style="padding: 28px 32px; background-color: #ff9854; color: #260090; text-align: center;">
                        <p style="margin: 0; font-family: Georgia, 'Times New Roman', serif; font-size: 24px; line-height: 1.3;">Propósito Ser Uno</p>
                    </td>
                </tr>
                <tr>
                    <td style="padding: 32px;">
                        <p style="margin: 0 0 8px; color: #784bf2; font-size: 13px; font-weight: bold; letter-spacing: 1px; text-transform: uppercase;">${eyebrow}</p>
                        <h1 style="margin: 0 0 18px; color: #260090; font-family: Georgia, 'Times New Roman', serif; font-size: 28px; font-weight: normal; line-height: 1.25;">${title}</h1>
                        <p style="margin: 0 0 24px; color: #4d4852; font-size: 15px; line-height: 1.6;">${message}</p>
                        <div style="padding: 20px; background-color: #fff4ec; border-left: 4px solid #ff9854; color: #4d4852; font-size: 15px; line-height: 1.6;">
                            ${details}
                        </div>
                    </td>
                </tr>
                <tr>
                    <td style="padding: 20px 32px; background-color: #260090; color: #ffffff; font-size: 12px; line-height: 1.5; text-align: center;">Propósito Ser Uno · ${new Date().getFullYear()}</td>
                </tr>
            </table>
        </div>
    `;
}

export const POST: APIRoute = async ({ cookies, request, url }) => {
    if (request.headers.get('origin') !== url.origin) {
        return new Response(JSON.stringify({ error: 'Solicitud no válida.' }), {
            status: 403,
            headers: { 'Content-Type': 'application/json' },
        });
    }

    const resendApiKey = import.meta.env.RESEND_API_KEY;
    if (!resendApiKey) {
        return new Response(JSON.stringify({ error: 'No está disponible el servicio de notificaciones. No se realizó la baja.' }), {
            status: 503,
            headers: { 'Content-Type': 'application/json' },
        });
    }

    try {
        const supabase = getSupabaseClient();
        const accessToken = cookies.get('sb-access-token')?.value;
        const refreshToken = cookies.get('sb-refresh-token')?.value;
        let user = null;

        if (accessToken) {
            const { data } = await supabase.auth.getUser(accessToken);
            user = data.user;
        }

        if (!user && refreshToken) {
            const { data: refreshed } = await supabase.auth.refreshSession({ refresh_token: refreshToken });
            if (refreshed.session && refreshed.user) {
                user = refreshed.user;
                const isProd = import.meta.env.PROD;
                cookies.set('sb-access-token', refreshed.session.access_token, {
                    path: '/',
                    httpOnly: true,
                    secure: isProd,
                    sameSite: 'lax',
                    maxAge: 60 * 60,
                });
                cookies.set('sb-refresh-token', refreshed.session.refresh_token, {
                    path: '/',
                    httpOnly: true,
                    secure: isProd,
                    sameSite: 'lax',
                    maxAge: 60 * 60 * 24 * 7,
                });
            }
        }

        if (!user) {
            return new Response(JSON.stringify({ error: 'Tu sesión expiró. Iniciá sesión nuevamente para solicitar la baja.' }), {
                status: 401,
                headers: { 'Content-Type': 'application/json' },
            });
        }

        if (isAdminEmail(user.email)) {
            return new Response(JSON.stringify({ error: 'Las cuentas administradoras no pueden darse de baja desde el portal.' }), {
                status: 403,
                headers: { 'Content-Type': 'application/json' },
            });
        }

        if (!user.email) {
            return new Response(JSON.stringify({ error: 'No se encontró un correo asociado a tu cuenta.' }), {
                status: 400,
                headers: { 'Content-Type': 'application/json' },
            });
        }

        const { error: deleteError } = await getSupabaseAdmin().auth.admin.deleteUser(user.id);
        if (deleteError) throw deleteError;

        cookies.delete('sb-access-token', { path: '/' });
        cookies.delete('sb-refresh-token', { path: '/' });
        cookies.delete('psu-logged', { path: '/' });
        cookies.delete('psu-admin-verified', { path: '/' });

        const resend = new Resend(resendApiKey);
        const notifications = await Promise.allSettled([
            resend.emails.send({
                from: sender,
                to: [adminEmail],
                replyTo: user.email,
                subject: 'Baja de membresía completada',
                text: `Se eliminó la cuenta del portal asociada al correo ${user.email}.`,
                html: cancellationEmailHtml(
                    'Notificación de baja',
                    'Baja de membresía completada',
                    'Se procesó automáticamente la baja de una cuenta del portal.',
                    `<p style="margin: 0 0 6px; color: #6d6875;">Correo de la cuenta</p><p style="margin: 0; color: #260090; font-weight: bold; word-break: break-word;">${escapeHtml(user.email)}</p>`
                ),
            }),
            resend.emails.send({
                from: sender,
                to: [user.email],
                replyTo: adminEmail,
                subject: 'Confirmación de baja de membresía',
                text: 'Tu baja de membresía fue procesada. La cuenta del portal y su acceso fueron eliminados automáticamente.',
                html: cancellationEmailHtml(
                    'Confirmación',
                    'Baja de membresía completada',
                    'Te confirmamos que se procesó la baja de tu membresía.',
                    '<p style="margin: 0 0 8px; color: #260090; font-weight: bold;">Tu cuenta del portal fue eliminada y el acceso quedó revocado.</p><p style="margin: 0; color: #4d4852;">Si no reconocés esta solicitud, respondé a este correo para contactar a Administración.</p>'
                ),
            }),
        ]);
        const [adminNotification, memberNotification] = notifications;
        const adminNotificationSent = adminNotification.status === 'fulfilled' && !adminNotification.value.error;
        const memberNotificationSent = memberNotification.status === 'fulfilled' && !memberNotification.value.error;
        const notificationsSent = adminNotificationSent && memberNotificationSent;

        if (!notificationsSent) {
            console.error('Error enviando notificaciones de baja:', {
                admin: adminNotification.status === 'rejected' ? adminNotification.reason : adminNotification.value.error,
                member: memberNotification.status === 'rejected' ? memberNotification.reason : memberNotification.value.error,
            });
            return new Response(JSON.stringify({
                deleted: true,
                notificationsSent: false,
                adminNotificationSent,
                memberNotificationSent,
                message: adminNotificationSent
                    ? 'La cuenta se eliminó, pero no se pudo enviar la confirmación por correo.'
                    : 'La cuenta se eliminó, pero no se pudo avisar a Administración. Contactá a Administración.',
            }), {
                status: 200,
                headers: { 'Content-Type': 'application/json' },
            });
        }

        return new Response(JSON.stringify({
            deleted: true,
            notificationsSent: true,
            message: 'La baja se completó y enviamos la confirmación por correo.',
        }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
        });
    } catch (error) {
        console.error('Error al procesar la baja de membresía:', error);
        return new Response(JSON.stringify({ error: 'No se pudo completar la baja. Intentá nuevamente o contactá a Administración.' }), {
            status: 500,
            headers: { 'Content-Type': 'application/json' },
        });
    }
};
