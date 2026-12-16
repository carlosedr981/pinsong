import { Bell, CheckCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { useAppNotifications } from "@/hooks/useAppNotifications";

export function NotificationBell() {
  const { notifications, unreadCount, loading, markRead, markAllRead } = useAppNotifications();
  return (
    <Sheet>
      <SheetTrigger asChild>
        <Button variant="ghost" size="icon" aria-label={`Notificações: ${unreadCount} não lidas`} className="relative h-11 w-11 text-primary-foreground hover:bg-primary-foreground/10">
          <Bell className="h-6 w-6" />
          {unreadCount > 0 && <Badge className="absolute -right-0.5 -top-0.5 flex h-5 min-w-5 items-center justify-center border-0 bg-red-600 px-1 text-[10px] text-white">{unreadCount > 99 ? "99+" : unreadCount}</Badge>}
        </Button>
      </SheetTrigger>
      <SheetContent side="right" className="flex w-[min(92vw,380px)] flex-col">
        <SheetHeader>
          <div className="flex items-center justify-between gap-2 pr-6">
            <SheetTitle>Notificações</SheetTitle>
            {unreadCount > 0 && <Button variant="ghost" size="sm" onClick={markAllRead}><CheckCheck className="mr-1 h-4 w-4" />Ler todas</Button>}
          </div>
        </SheetHeader>
        <div className="mt-4 min-h-0 flex-1 space-y-2 overflow-y-auto pb-6">
          {loading ? <p className="py-8 text-center text-sm text-muted-foreground">Carregando notificações...</p> :
            notifications.length === 0 ? <div className="py-12 text-center"><Bell className="mx-auto mb-3 h-8 w-8 text-muted-foreground/50" /><p className="text-sm text-muted-foreground">Nenhuma notificação por enquanto.</p></div> :
            notifications.map((item) => <button type="button" key={item.id} onClick={() => !item.read_at && markRead(item.id)} className={`w-full rounded-xl border p-3 text-left transition-colors hover:bg-muted/70 ${item.read_at ? "bg-background opacity-70" : "border-primary/30 bg-primary/5"}`}>
              <div className="flex items-start gap-2"><span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${item.read_at ? "bg-muted-foreground/30" : "bg-red-600"}`} /><span className="min-w-0 flex-1"><span className="block text-sm font-semibold">{item.title}</span><span className="mt-1 block break-words text-sm text-muted-foreground">{item.message}</span><span className="mt-2 block text-xs text-muted-foreground">{new Date(item.created_at).toLocaleString("pt-BR")}</span></span></div>
            </button>)
          }
        </div>
      </SheetContent>
    </Sheet>
  );
}
