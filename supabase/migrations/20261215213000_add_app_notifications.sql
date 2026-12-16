-- Persistent in-app notifications for new work schedules and payments.
CREATE TABLE IF NOT EXISTS public.app_notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  type TEXT NOT NULL CHECK (type IN ('new_schedule', 'payment_received')),
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  related_schedule_id UUID NULL REFERENCES public.work_schedules(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  read_at TIMESTAMPTZ NULL
);

CREATE INDEX IF NOT EXISTS app_notifications_user_created_idx
  ON public.app_notifications(user_id, created_at DESC);

ALTER TABLE public.app_notifications ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users read own app notifications" ON public.app_notifications;
CREATE POLICY "Users read own app notifications"
  ON public.app_notifications FOR SELECT TO authenticated
  USING (user_id = auth.uid());

DROP POLICY IF EXISTS "Users update own app notifications" ON public.app_notifications;
CREATE POLICY "Users update own app notifications"
  ON public.app_notifications FOR UPDATE TO authenticated
  USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());

REVOKE ALL ON public.app_notifications FROM anon;
GRANT SELECT, UPDATE ON public.app_notifications TO authenticated;

CREATE OR REPLACE FUNCTION public.notify_work_schedule_events()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.employee_id IS NOT NULL THEN
      INSERT INTO public.app_notifications(user_id, type, title, message, related_schedule_id)
      VALUES (
        NEW.employee_id,
        'new_schedule',
        'Nova escala adicionada',
        'Uma nova escala foi adicionada para ' || TO_CHAR(NEW.date, 'DD/MM/YYYY') || '.',
        NEW.id
      );
    END IF;
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE' AND OLD.paid_at IS NULL AND NEW.paid_at IS NOT NULL AND NEW.employee_id IS NOT NULL THEN
    INSERT INTO public.app_notifications(user_id, type, title, message, related_schedule_id)
    VALUES (
      NEW.employee_id,
      'payment_received',
      'Pagamento realizado',
      'O pagamento da sua escala de ' || TO_CHAR(NEW.date, 'DD/MM/YYYY') || ' foi marcado como PAGO.',
      NEW.id
    );
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_notify_new_work_schedule ON public.work_schedules;
CREATE TRIGGER trg_notify_new_work_schedule
AFTER INSERT ON public.work_schedules
FOR EACH ROW EXECUTE FUNCTION public.notify_work_schedule_events();

DROP TRIGGER IF EXISTS trg_notify_work_schedule_payment ON public.work_schedules;
CREATE TRIGGER trg_notify_work_schedule_payment
AFTER UPDATE OF paid_at ON public.work_schedules
FOR EACH ROW EXECUTE FUNCTION public.notify_work_schedule_events();

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime')
     AND NOT EXISTS (
       SELECT 1 FROM pg_publication_tables
       WHERE pubname = 'supabase_realtime'
         AND schemaname = 'public'
         AND tablename = 'app_notifications'
     ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.app_notifications;
  END IF;
END;
$$;
