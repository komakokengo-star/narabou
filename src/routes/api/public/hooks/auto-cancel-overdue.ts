import { createFileRoute } from "@tanstack/react-router";

/**
 * pg_cron から定期的に呼び出し、希望日時を大きく超過した未マッチ依頼(open)を
 * 自動キャンセルする。サーバー専用の認証情報を検証。
 */
export const Route = createFileRoute("/api/public/hooks/auto-cancel-overdue")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const { authenticateCronRequest } = await import("@/integrations/supabase/cron-auth");
        const rejection = await authenticateCronRequest(request);
        if (rejection) return rejection;
        const { autoCancelOverdueRequests } = await import("@/lib/payment-jobs.server");
        const result = await autoCancelOverdueRequests();
        return new Response(JSON.stringify({ ok: true, ...result }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      },
    },
  },
});
