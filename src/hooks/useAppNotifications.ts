import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";

type AppNotification = {
  id: string;
  type: string;
  title: string;
  message: string;
  created_at: string;
  read_at: string | null;
  related_schedule_id: string | null;
};

export function useAppNotifications() {
  const { user } = useAuth();
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [loading, setLoading] = useState(true);
  const unreadCount = notifications.filter((item) => !item.read_at).length;

  const load = useCallback(async () => {
    if (!user) { setNotifications([]); setLoading(false); return; }
    const { data, error } = await (supabase as any)
      .from("app_notifications")
      .select("id,type,title,message,created_at,read_at,related_schedule_id")
      .eq("user_id", user.id)
      .order("created_at", { ascending: false })
      .limit(40);
    if (!error) setNotifications(data || []);
    setLoading(false);
  }, [user]);

  useEffect(() => {
    load();
    if (!user) return;
    const channel = supabase.channel(`app-notifications-${user.id}`)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "app_notifications", filter: `user_id=eq.${user.id}` }, (payload) => {
        const item = payload.new as AppNotification;
        setNotifications((current) => [item, ...current.filter((entry) => entry.id !== item.id)].slice(0, 40));
      })
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "app_notifications", filter: `user_id=eq.${user.id}` }, (payload) => {
        const item = payload.new as AppNotification;
        setNotifications((current) => current.map((entry) => entry.id === item.id ? item : entry));
      })
      .subscribe();
    return () => { supabase.removeChannel(channel); };
  }, [user, load]);

  const markRead = useCallback(async (id: string) => {
    if (!user) return;
    const readAt = new Date().toISOString();
    setNotifications((current) => current.map((item) => item.id === id ? { ...item, read_at: readAt } : item));
    const { error } = await (supabase as any).from("app_notifications").update({ read_at: readAt }).eq("id", id).eq("user_id", user.id);
    if (error) load();
  }, [user, load]);

  const markAllRead = useCallback(async () => {
    if (!user || unreadCount === 0) return;
    const ids = notifications.filter((item) => !item.read_at).map((item) => item.id);
    const readAt = new Date().toISOString();
    setNotifications((current) => current.map((item) => ({ ...item, read_at: item.read_at || readAt })));
    const { error } = await (supabase as any).from("app_notifications").update({ read_at: readAt }).in("id", ids).eq("user_id", user.id);
    if (error) load();
  }, [user, notifications, unreadCount, load]);

  return { notifications, unreadCount, loading, markRead, markAllRead, refresh: load };
}
