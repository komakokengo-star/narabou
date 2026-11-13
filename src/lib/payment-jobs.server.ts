// Privileged jobs are callable only inside authenticated server routes, never client RPCs.
async function _captureAuthorized(requestId: string) {
  const { getStripe } = await import("@/lib/stripe.server");
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const stripe = getStripe();
  const { data: authPayments } = await supabaseAdmin
    .from("payments").select("*").eq("request_id", requestId).eq("status", "authorized");
  let capturedTotal = 0;
  for (const p of authPayments ?? []) {
    if (!p.stripe_payment_intent_id) continue;
    try {
      await stripe.paymentIntents.capture(p.stripe_payment_intent_id);
      await supabaseAdmin.from("payments").update({
        status: "paid", captured_at: new Date().toISOString(),
      }).eq("id", p.id);
      capturedTotal += p.amount;
    } catch (e) {
      console.error("capture failed", e);
      throw new Error("決済の確定に失敗しました");
    }
  }
  return { capturedTotal, count: (authPayments ?? []).length };
}

// 期限切れの受け取り確認を自動確定（cron から呼ぶ）
export async function autoConfirmExpired() {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const nowIso = new Date().toISOString();
    const { data: rows } = await supabaseAdmin
      .from("matches")
      .select("id, request_id, confirm_deadline_at")
      .eq("status", "awaiting_confirmation")
      .lte("confirm_deadline_at", nowIso);
    let processed = 0;
    for (const m of rows ?? []) {
      if (!m.request_id) continue;
      try {
        await _captureAuthorized(m.request_id);
        await supabaseAdmin.from("matches").update({
          status: "completed",
          confirmed_at: nowIso,
          auto_confirmed: true,
        }).eq("id", m.id);
        await supabaseAdmin.from("requests").update({ status: "completed" }).eq("id", m.request_id);
        processed++;
      } catch (e) {
        console.error("auto-confirm failed", m.id, e);
      }
    }
    return { processed, scanned: (rows ?? []).length };
  }

// 希望日時を超過した未マッチ依頼（open）を自動キャンセル
// 猶予: desired_time + OVERDUE_GRACE_MINUTES を経過したものが対象
export const OVERDUE_GRACE_MINUTES = 30;

export async function autoCancelOverdueRequests() {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const cutoff = new Date(Date.now() - OVERDUE_GRACE_MINUTES * 60 * 1000).toISOString();
    const { data: rows } = await supabaseAdmin
      .from("requests")
      .select("id, customer_id, store_name, request_number, desired_time")
      .eq("status", "open")
      .not("desired_time", "is", null)
      .lt("desired_time", cutoff);
    let canceled = 0;
    for (const r of rows ?? []) {
      const { error } = await supabaseAdmin
        .from("requests")
        .update({ status: "canceled" })
        .eq("id", r.id)
        .eq("status", "open");
      if (error) {
        console.error("auto-cancel overdue failed", r.id, error);
        continue;
      }
      canceled++;
      await supabaseAdmin.rpc("notify_admin", {
        p_kind: "request_auto_canceled_overdue",
        p_severity: "warn",
        p_title: `希望時刻超過で自動キャンセル: ${r.store_name}`,
        p_body: `#${String(r.request_number ?? "").padStart(4, "0")} が希望時刻超過(${OVERDUE_GRACE_MINUTES}分)で自動キャンセルされました`,
        p_request_id: r.id,
        p_actor_id: r.customer_id,
        p_details: { desired_time: r.desired_time, grace_minutes: OVERDUE_GRACE_MINUTES },
      });
    }
    return { scanned: (rows ?? []).length, canceled };
  }

// 放置マッチの強制完了（希望日時 + ABANDON_HOURS 経過しても完了/紛争になっていないもの）
// 顧客請求は void（¥0）、代行者報酬も¥0。
export const ABANDON_HOURS = 2;

export async function autoForceCompleteAbandoned() {
    const { getStripe, ensureWalletDomains } = await import("@/lib/stripe.server");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const stripe = getStripe();
    const cutoffIso = new Date(Date.now() - ABANDON_HOURS * 60 * 60 * 1000).toISOString();

    const activeStatuses = ["approved", "in_progress", "arrived", "awaiting_confirmation"] as const;
    const { data: allRows } = await supabaseAdmin
      .from("matches")
      .select("id, request_id, worker_id, status, end_time, requests(id, status, desired_time, store_name, request_number, customer_id)")
      .in("status", activeStatuses);
    const rows = (allRows ?? []).filter((m) => {
      const r = (m as unknown as { requests: { desired_time: string | null } | null }).requests;
      return r?.desired_time && r.desired_time < cutoffIso;
    });


    let processed = 0;
    for (const m of rows ?? []) {
      const req = (m as unknown as { requests: { id: string; store_name: string; request_number: number | null; customer_id: string; desired_time: string } }).requests;
      if (!req) continue;
      try {
        const { data: pays } = await supabaseAdmin
          .from("payments").select("*").eq("request_id", req.id)
          .in("status", ["authorized", "pending"]);
        for (const p of pays ?? []) {
          let voided = !p.stripe_payment_intent_id;
          if (p.stripe_payment_intent_id) {
            try {
              await stripe.paymentIntents.cancel(p.stripe_payment_intent_id);
              voided = true;
            } catch (e) {
              console.error("void on force-complete failed", p.id, e);
            }
          }
          if (voided) {
            await supabaseAdmin.from("payments").update({
              status: "canceled",
              platform_fee: 0,
              worker_payout: 0,
            }).eq("id", p.id);
          }
        }

        const nowIso = new Date().toISOString();
        const existingEnd = (m as unknown as { end_time?: string | null }).end_time ?? null;
        await supabaseAdmin.from("matches").update({
          status: "completed",
          confirmed_at: nowIso,
          auto_confirmed: true,
          force_completed_at: nowIso,
          force_completion_reason: `希望日時から${ABANDON_HOURS}時間経過しても完了報告がなく、放置案件として強制完了（報酬¥0）`,
          end_time: existingEnd ?? nowIso,
        }).eq("id", m.id);
        await supabaseAdmin.from("requests").update({ status: "completed", total_fee: 0 }).eq("id", req.id);
        await supabaseAdmin.from("payments").update({ platform_fee: 0, worker_payout: 0 })
          .eq("request_id", req.id)
          .eq("status", "canceled");

        await supabaseAdmin.rpc("notify_admin", {
          p_kind: "match_force_completed_abandoned",
          p_severity: "alert",
          p_title: `放置案件を強制完了: ${req.store_name}`,
          p_body: `#${String(req.request_number ?? "").padStart(4, "0")} が希望日時+${ABANDON_HOURS}h経過で強制完了(報酬¥0)されました`,
          p_request_id: req.id,
          p_actor_id: (m as unknown as { worker_id: string }).worker_id,
          p_details: { desired_time: req.desired_time, abandon_hours: ABANDON_HOURS, previous_match_status: (m as unknown as { status: string }).status },
        });
        processed++;
      } catch (e) {
        console.error("auto-force-complete failed", m.id, e);
      }
    }
    return { scanned: (rows ?? []).length, processed };
  }


