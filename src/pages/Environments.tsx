import { useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { Plus, Building2, ArrowLeft, Pencil, Trash2, Users, Loader2, Search, ChevronDown, Shield, UserPlus, X, Wallet, Save } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Label } from "@/components/ui/label";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/hooks/useAuth";
import { supabase } from "@/integrations/supabase/client";
import { cn } from "@/lib/utils";
import { format, endOfMonth } from "date-fns";

interface Environment { id: string; name: string; slug: string; created_at: string; fortnightly_revenue?: number | null; employeeCount?: number; admins?: EnvironmentAdmin[]; isOpen?: boolean; }
interface Employee { id: string; full_name: string; email: string | null; phone: string | null; cpf: string | null; avatar_url: string | null; environment_id: string | null; environment_ids: string[]; }
interface EnvironmentAdmin { id: string; user_id: string; environment_id: string; profile: { id: string; full_name: string; email: string | null; avatar_url: string | null; }; }

export default function Environments() {
  const [environments, setEnvironments] = useState<Environment[]>([]);
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [dialogOpen, setDialogOpen] = useState(false);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [editingEnv, setEditingEnv] = useState<Environment | null>(null);
  const [deletingEnv, setDeletingEnv] = useState<Environment | null>(null);
  const [envName, setEnvName] = useState("");
  const [saving, setSaving] = useState(false);
  const [fortnightRevenue, setFortnightRevenue] = useState<Record<string, string>>({});
  const [fortnightCosts, setFortnightCosts] = useState<Record<string, number>>({});
  const [isGlobalAdmin, setIsGlobalAdmin] = useState(false);
  const [savingFinanceEnv, setSavingFinanceEnv] = useState<string | null>(null);
  const [assignDialogOpen, setAssignDialogOpen] = useState(false);
  const [selectedEmployee, setSelectedEmployee] = useState<Employee | null>(null);
  const [selectedEnvId, setSelectedEnvId] = useState("");
  const [adminDialogOpen, setAdminDialogOpen] = useState(false);
  const [selectedEnvForAdmin, setSelectedEnvForAdmin] = useState<Environment | null>(null);
  const [adminEmail, setAdminEmail] = useState("");
  const { user } = useAuth();
  const navigate = useNavigate();
  const { toast } = useToast();

  useEffect(() => {
    const checkAdmin = async () => {
      if (!user) { navigate("/auth"); return; }
      const { data } = await supabase.rpc("has_role", { _user_id: user.id, _role: "admin" });
      if (!data) { navigate("/"); return; }
      fetchData();
    };
    checkAdmin();
  }, [user, navigate]);

  const fetchData = async () => {
    try {
      const { data: envData, error: envError } = await supabase.from("environments").select("*").order("name");
      if (envError) throw envError;
      const today = new Date();
      const periodStart = new Date(today.getFullYear(), today.getMonth(), today.getDate() <= 15 ? 1 : 16);
      const periodEnd = today.getDate() <= 15 ? new Date(today.getFullYear(), today.getMonth(), 15) : endOfMonth(today);
      // O administrador global pode também cumprir escalas, mas seus valores não
      // representam custo a pagar a funcionários e devem permanecer no saldo livre.
      const { data: globalAdminRoles, error: globalAdminError } = await supabase
        .from("user_roles")
        .select("user_id")
        .eq("role", "admin")
        .is("environment_id", null);
      if (globalAdminError) throw globalAdminError;
      const globalAdminIds = new Set((globalAdminRoles || []).map((role: { user_id: string }) => role.user_id));
      setIsGlobalAdmin(!!user?.id && globalAdminIds.has(user.id));

      const { data: scheduleRows, error: scheduleError } = await supabase.from("work_schedules").select("environment_id,employee_id,daily_rate,date").gte("date", format(periodStart, "yyyy-MM-dd")).lte("date", format(periodEnd, "yyyy-MM-dd"));
      if (scheduleError) throw scheduleError;
      const costMap: Record<string, number> = {};
      (scheduleRows || []).forEach((row: any) => {
        if (row.environment_id && !globalAdminIds.has(row.employee_id)) {
          costMap[row.environment_id] = (costMap[row.environment_id] || 0) + Number(row.daily_rate || 0);
        }
      });
      setFortnightCosts(costMap);
      const { data: empData, error: empError } = await supabase.from("profiles").select("id, full_name, email, phone, cpf, avatar_url, environment_id").order("full_name");
      if (empError) throw empError;
      const { data: assignments, error: assignmentsError } = await supabase.from("employee_environments").select("user_id, environment_id");
      if (assignmentsError) throw assignmentsError;
      const { data: adminRoles, error: rolesError } = await supabase.from("user_roles").select("id, user_id, environment_id").eq("role", "admin").not("environment_id", "is", null);
      if (rolesError) throw rolesError;

      const assignmentMap = new Map<string, string[]>();
      (assignments || []).forEach((assignment: { user_id: string; environment_id: string }) => {
        const ids = assignmentMap.get(assignment.user_id) || [];
        if (!ids.includes(assignment.environment_id)) ids.push(assignment.environment_id);
        assignmentMap.set(assignment.user_id, ids);
      });

      const employeesWithAssignments: Employee[] = (empData || []).map((employee: any) => ({
        ...employee,
        environment_ids: assignmentMap.get(employee.id) || (employee.environment_id ? [employee.environment_id] : []),
      }));

      const adminUserIds = (adminRoles || []).map(r => r.user_id);
      let adminProfiles: Employee[] = [];
      if (adminUserIds.length > 0) {
        const { data: profiles } = await supabase.from("profiles").select("id, full_name, email, avatar_url").in("id", adminUserIds);
        adminProfiles = (profiles || []).map((p: any) => ({ ...p, environment_id: null, environment_ids: [] }));
      }

      const envsWithCounts = (envData || []).map(env => {
        const envAdminRoles = (adminRoles || []).filter(r => r.environment_id === env.id);
        const admins = envAdminRoles.map(role => {
          const profile = adminProfiles.find(p => p.id === role.user_id);
          return { id: role.id, user_id: role.user_id, environment_id: role.environment_id, profile: profile ? { id: profile.id, full_name: profile.full_name, email: profile.email, avatar_url: profile.avatar_url } : { id: role.user_id, full_name: "Usuário", email: null, avatar_url: null } };
        });
        return { ...env, employeeCount: employeesWithAssignments.filter(e => e.environment_ids.includes(env.id)).length, admins, isOpen: false };
      });

      setFortnightRevenue(Object.fromEntries((envData || []).map((env: any) => [env.id, String(env.fortnightly_revenue ?? "")])));
      setEnvironments(envsWithCounts);
      setEmployees(employeesWithAssignments);
    } catch (error) {
      console.error("Error fetching data:", error);
      toast({ variant: "destructive", title: "Erro ao carregar dados", description: "Não foi possível carregar os ambientes." });
    } finally { setLoading(false); }
  };

  const generateSlug = (name: string) => name.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "");

  const handleSaveEnvironmentFinance = async (env: Environment) => {
    const raw = (fortnightRevenue[env.id] || "").trim().replace(",", ".");
    const amount = raw === "" ? 0 : Number(raw);
    if (!Number.isFinite(amount) || amount < 0) { toast({ variant: "destructive", title: "Valor inválido", description: "Informe um valor válido e não negativo." }); return; }
    setSavingFinanceEnv(env.id);
    try {
      const { error } = await supabase.from("environments").update({ fortnightly_revenue: amount } as any).eq("id", env.id);
      if (error) throw error;
      setEnvironments(current => current.map(item => item.id === env.id ? { ...item, fortnightly_revenue: amount } : item));
      toast({ title: "Financeiro do ambiente salvo", description: `O valor da quinzena de ${env.name} foi atualizado.` });
    } catch (error: any) {
      toast({ variant: "destructive", title: "Erro ao salvar financeiro", description: error.message || "Confira se a atualização SQL foi executada no Supabase." });
    } finally { setSavingFinanceEnv(null); }
  };
  const money = (value: number) => value.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

  const handleSaveEnvironment = async () => {
    if (!envName.trim()) { toast({ variant: "destructive", title: "Nome obrigatório", description: "Digite um nome para o ambiente." }); return; }
    setSaving(true);
    try {
      const slug = generateSlug(envName);
      if (editingEnv) {
        const { error } = await supabase.from("environments").update({ name: envName, slug }).eq("id", editingEnv.id);
        if (error) throw error;
        toast({ title: "Ambiente atualizado!", description: "O ambiente foi atualizado com sucesso." });
      } else {
        const { error } = await supabase.from("environments").insert({ name: envName, slug, created_by: user?.id });
        if (error) {
          if (error.message.includes("duplicate key")) throw new Error("Já existe um ambiente com este nome.");
          throw error;
        }
        toast({ title: "Ambiente criado!", description: `O ambiente "${envName}" foi criado com sucesso.` });
      }
      setDialogOpen(false); setEditingEnv(null); setEnvName(""); await fetchData();
    } catch (error: unknown) {
      console.error("Error saving environment:", error);
      toast({ variant: "destructive", title: "Erro ao salvar", description: error instanceof Error ? error.message : "Não foi possível salvar o ambiente." });
    } finally { setSaving(false); }
  };

  const handleDeleteEnvironment = async () => {
    if (!deletingEnv) return;
    setSaving(true);
    try {
      const { error: assignmentError } = await supabase.from("employee_environments").delete().eq("environment_id", deletingEnv.id);
      if (assignmentError) throw assignmentError;
      const { error: updateError } = await supabase.from("profiles").update({ environment_id: null }).eq("environment_id", deletingEnv.id);
      if (updateError) throw updateError;
      const { error } = await supabase.from("environments").delete().eq("id", deletingEnv.id);
      if (error) throw error;
      toast({ title: "Ambiente excluído!", description: "O ambiente foi removido com sucesso." });
      setDeleteDialogOpen(false); setDeletingEnv(null); await fetchData();
    } catch (error: any) {
      console.error("Error deleting environment:", error);
      toast({ variant: "destructive", title: "Erro ao excluir", description: error.message || "Não foi possível excluir o ambiente." });
    } finally { setSaving(false); }
  };

  const handleAssignEmployee = async () => {
    if (!selectedEmployee) return;
    setSaving(true);
    try {
      const { error: deleteError } = await supabase.from("employee_environments").delete().eq("user_id", selectedEmployee.id);
      if (deleteError) throw deleteError;
      if (selectedEnvId) {
        const { error: insertError } = await supabase.from("employee_environments").insert({ user_id: selectedEmployee.id, environment_id: selectedEnvId });
        if (insertError) throw insertError;
      }
      const { error: profileError } = await supabase.from("profiles").update({ environment_id: selectedEnvId || null }).eq("id", selectedEmployee.id);
      if (profileError) throw profileError;
      toast({ title: "Funcionário atualizado!", description: selectedEnvId ? "Funcionário vinculado ao ambiente." : "Funcionário removido do ambiente." });
      setAssignDialogOpen(false); setSelectedEmployee(null); setSelectedEnvId(""); await fetchData();
    } catch (error: any) {
      console.error("Error assigning employee:", error);
      toast({ variant: "destructive", title: "Erro ao atualizar", description: error.message || "Não foi possível atualizar o funcionário." });
    } finally { setSaving(false); }
  };

  const handleAddAdmin = async () => {
    if (!selectedEnvForAdmin || !adminEmail.trim()) { toast({ variant: "destructive", title: "Email obrigatório", description: "Digite o email do administrador." }); return; }
    setSaving(true);
    try {
      const { data: profile, error: profileError } = await supabase.from("profiles").select("id, full_name").eq("email", adminEmail.trim().toLowerCase()).maybeSingle();
      if (profileError) throw profileError;
      if (!profile) { toast({ variant: "destructive", title: "Usuário não encontrado", description: "Nenhum usuário cadastrado com este email." }); setSaving(false); return; }
      const { data: existingRole } = await supabase.from("user_roles").select("id").eq("user_id", profile.id).eq("role", "admin").eq("environment_id", selectedEnvForAdmin.id).maybeSingle();
      if (existingRole) { toast({ variant: "destructive", title: "Já é administrador", description: "Este usuário já é administrador deste ambiente." }); setSaving(false); return; }
      const { error } = await supabase.from("user_roles").insert({ user_id: profile.id, role: "admin", environment_id: selectedEnvForAdmin.id });
      if (error) throw error;
      const { data: existingAssignments } = await supabase.from("employee_environments").select("environment_id").eq("user_id", profile.id);
      if (!(existingAssignments || []).some((a: any) => a.environment_id === selectedEnvForAdmin.id)) {
        const { error: assignmentError } = await supabase.from("employee_environments").insert({ user_id: profile.id, environment_id: selectedEnvForAdmin.id });
        if (assignmentError) throw assignmentError;
      }
      await supabase.from("profiles").update({ environment_id: selectedEnvForAdmin.id }).eq("id", profile.id).is("environment_id", null);
      toast({ title: "Administrador adicionado!", description: `${profile.full_name} agora é admin de ${selectedEnvForAdmin.name}.` });
      setAdminDialogOpen(false); setAdminEmail(""); setSelectedEnvForAdmin(null); await fetchData();
    } catch (error: any) {
      console.error("Error adding admin:", error);
      toast({ variant: "destructive", title: "Erro ao adicionar", description: error.message || "Não foi possível adicionar o administrador." });
    } finally { setSaving(false); }
  };

  const handleRemoveAdmin = async (adminRoleId: string, adminName: string) => {
    setSaving(true);
    try {
      const { error } = await supabase.from("user_roles").delete().eq("id", adminRoleId);
      if (error) throw error;
      toast({ title: "Administrador removido!", description: `${adminName} não é mais admin deste ambiente.` });
      await fetchData();
    } catch (error: any) {
      console.error("Error removing admin:", error);
      toast({ variant: "destructive", title: "Erro ao remover", description: error.message || "Não foi possível remover o administrador." });
    } finally { setSaving(false); }
  };

  const toggleEnvironment = (envId: string) => setEnvironments(prev => prev.map(env => env.id === envId ? { ...env, isOpen: !env.isOpen } : env));
  const getEnvironmentEmployees = (envId: string) => employees.filter(emp => emp.environment_ids.includes(envId));
  const getUnassignedEmployees = () => employees.filter(emp => emp.environment_ids.length === 0);
  const filteredEnvironments = environments.filter(env => env.name.toLowerCase().includes(search.toLowerCase()) || env.slug.toLowerCase().includes(search.toLowerCase()));

  if (loading) return <div className="min-h-screen flex items-center justify-center bg-background"><Loader2 className="h-8 w-8 animate-spin text-primary" /></div>;

  return (
    <div className="min-h-screen bg-background">
      <div className="gradient-hero p-4 pt-8 pb-6">
        <div className="flex items-center gap-3 mb-4">
          <Button variant="ghost" size="icon" onClick={() => navigate("/admin")} className="text-primary-foreground hover:bg-primary-foreground/10"><ArrowLeft className="h-5 w-5" /></Button>
          <div className="flex-1"><h1 className="text-xl font-bold text-primary-foreground">Gerenciar Ambientes</h1><p className="text-primary-foreground/80 text-sm">{environments.length} ambiente{environments.length !== 1 ? "s" : ""} cadastrado{environments.length !== 1 ? "s" : ""}</p></div>
          <Button onClick={() => { setEditingEnv(null); setEnvName(""); setDialogOpen(true); }} className="bg-background/20 hover:bg-background/30 text-primary-foreground"><Plus className="h-4 w-4 mr-1" />Novo</Button>
        </div>
        <div className="relative"><Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-primary-foreground/60" /><Input placeholder="Buscar ambiente..." value={search} onChange={e => setSearch(e.target.value)} className="pl-10 bg-background/20 border-0 text-primary-foreground placeholder:text-primary-foreground/60" /></div>
      </div>

      <div className="px-4 py-6 space-y-3">
        {getUnassignedEmployees().length > 0 && <Card className="border-0 shadow-md overflow-hidden border-l-4 border-l-warning"><Collapsible><CollapsibleTrigger asChild><CardHeader className="p-4 cursor-pointer hover:bg-muted/50 transition-colors"><div className="flex items-center gap-3"><div className="h-10 w-10 rounded-lg bg-warning/20 flex items-center justify-center"><Users className="h-5 w-5 text-warning" /></div><div className="flex-1"><CardTitle className="text-base">Sem Ambiente</CardTitle><p className="text-sm text-muted-foreground">Funcionários não vinculados</p></div><span className="text-sm font-medium text-warning">{getUnassignedEmployees().length} funcionário{getUnassignedEmployees().length !== 1 ? "s" : ""}</span><ChevronDown className="h-5 w-5 text-muted-foreground" /></div></CardHeader></CollapsibleTrigger><CollapsibleContent><CardContent className="p-4 pt-0 border-t"><div className="space-y-2">{getUnassignedEmployees().map(emp => { const initials = emp.full_name.split(" ").map(n => n[0]).join("").slice(0, 2).toUpperCase(); return <div key={emp.id} className="flex items-center gap-3 p-2 rounded-lg hover:bg-muted/50 cursor-pointer" onClick={() => { setSelectedEmployee(emp); setSelectedEnvId(""); setAssignDialogOpen(true); }}><Avatar className="h-8 w-8"><AvatarImage src={emp.avatar_url || undefined} /><AvatarFallback className="text-xs">{initials}</AvatarFallback></Avatar><div className="flex-1 min-w-0"><p className="text-sm font-medium truncate">{emp.full_name}</p><p className="text-xs text-muted-foreground truncate">{emp.email}</p></div><Button variant="ghost" size="sm">Vincular</Button></div>; })}</div></CardContent></CollapsibleContent></Collapsible></Card>}

        {filteredEnvironments.length === 0 ? <Card className="border-0 shadow-md"><CardContent className="py-12 text-center"><Building2 className="h-12 w-12 mx-auto text-muted-foreground/50 mb-4" /><p className="text-muted-foreground">Nenhum ambiente encontrado</p><p className="text-sm text-muted-foreground/70">Clique em "Novo" para criar um ambiente</p></CardContent></Card> : filteredEnvironments.map(env => <Card key={env.id} className="border-0 shadow-md overflow-hidden"><Collapsible open={env.isOpen} onOpenChange={() => toggleEnvironment(env.id)}><CollapsibleTrigger asChild><CardHeader className="p-4 cursor-pointer hover:bg-muted/50 transition-colors"><div className="flex items-center gap-3"><div className="h-10 w-10 rounded-lg bg-primary/10 flex items-center justify-center"><Building2 className="h-5 w-5 text-primary" /></div><div className="flex-1 min-w-0"><div className="flex items-center gap-2"><CardTitle className="text-base truncate">{env.name}</CardTitle><Button variant="ghost" size="icon" className="h-6 w-6 text-muted-foreground hover:text-primary" onClick={e => { e.stopPropagation(); setEditingEnv(env); setEnvName(env.name); setDialogOpen(true); }}><Pencil className="h-3 w-3" /></Button><Button variant="ghost" size="icon" className="h-6 w-6 text-muted-foreground hover:text-destructive" onClick={e => { e.stopPropagation(); setDeletingEnv(env); setDeleteDialogOpen(true); }}><Trash2 className="h-3 w-3" /></Button></div><p className="text-sm text-muted-foreground">Código: <span className="font-mono">{env.slug}</span></p></div><div className="flex items-center gap-2"><span className="text-sm font-medium text-primary">{env.employeeCount} funcionário{env.employeeCount !== 1 ? "s" : ""}</span><ChevronDown className={cn("h-5 w-5 text-muted-foreground transition-transform", env.isOpen && "rotate-180")} /></div></div></CardHeader></CollapsibleTrigger><CollapsibleContent><CardContent className="p-4 pt-0 border-t space-y-4">
          <div className="rounded-xl border bg-background p-3 space-y-3"><div className="flex items-center gap-2"><Wallet className="h-4 w-4 text-primary" /><p className="text-sm font-semibold">Financeiro da quinzena</p></div><div className="space-y-1"><Label htmlFor={`revenue-${env.id}`}>Quanto você recebe neste ambiente por quinzena (R$)</Label><div className="flex gap-2"><Input id={`revenue-${env.id}`} type="number" min="0" step="0.01" inputMode="decimal" placeholder="Ex.: 15000,00" value={fortnightRevenue[env.id] ?? String(env.fortnightly_revenue ?? "")} onChange={e => setFortnightRevenue(current => ({ ...current, [env.id]: e.target.value }))} /><Button size="icon" aria-label="Salvar valor da quinzena" disabled={savingFinanceEnv === env.id} onClick={() => handleSaveEnvironmentFinance(env)}>{savingFinanceEnv === env.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}</Button></div></div><div className="grid grid-cols-1 min-[420px]:grid-cols-3 gap-2"><div className="rounded-lg bg-muted/60 p-3"><p className="text-xs text-muted-foreground">Recebimento previsto</p><p className="text-base font-bold">{money(Number(fortnightRevenue[env.id] ?? env.fortnightly_revenue ?? 0))}</p></div><div className="rounded-lg bg-muted/60 p-3"><p className="text-xs text-muted-foreground">A pagar aos funcionários</p><p className="text-base font-bold">{money(fortnightCosts[env.id] || 0)}</p></div><div className="rounded-lg bg-primary/10 p-3"><p className="text-xs text-muted-foreground">Saldo livre estimado</p><p className={`text-base font-bold ${(Number(fortnightRevenue[env.id] ?? env.fortnightly_revenue ?? 0) - (fortnightCosts[env.id] || 0)) < 0 ? "text-destructive" : "text-primary"}`}>{money(Number(fortnightRevenue[env.id] ?? env.fortnightly_revenue ?? 0) - (fortnightCosts[env.id] || 0))}</p></div></div><p className="text-xs text-muted-foreground">Cálculo da quinzena atual ({format(new Date(new Date().getFullYear(), new Date().getMonth(), new Date().getDate() <= 15 ? 1 : 16), "dd/MM")} a {format(new Date(new Date().getFullYear(), new Date().getMonth(), new Date().getDate() <= 15 ? 15 : new Date(new Date().getFullYear(), new Date().getMonth() + 1, 0).getDate()), "dd/MM")}). O custo soma as diárias dos funcionários nas escalas deste ambiente no período. Escalas do administrador global não são descontadas do saldo livre.</p></div>
          <div className="bg-muted/50 rounded-lg p-3"><div className="flex items-center justify-between mb-2"><div className="flex items-center gap-2"><Shield className="h-4 w-4 text-primary" /><span className="text-sm font-medium">Administradores</span></div><Button variant="ghost" size="sm" className="h-7 text-xs" onClick={e => { e.stopPropagation(); setSelectedEnvForAdmin(env); setAdminEmail(""); setAdminDialogOpen(true); }}><UserPlus className="h-3 w-3 mr-1" />Adicionar</Button></div>{!env.admins || env.admins.length === 0 ? <p className="text-xs text-muted-foreground">Nenhum administrador definido</p> : <div className="space-y-1">{env.admins.map(admin => <div key={admin.id} className="flex items-center gap-2 p-1.5 bg-background rounded"><Avatar className="h-6 w-6"><AvatarImage src={admin.profile.avatar_url || undefined} /><AvatarFallback className="text-xs">{admin.profile.full_name.slice(0, 2).toUpperCase()}</AvatarFallback></Avatar><div className="flex-1 min-w-0"><p className="text-xs font-medium truncate">{admin.profile.full_name}</p><p className="text-xs text-muted-foreground truncate">{admin.profile.email}</p></div><Button variant="ghost" size="icon" className="h-6 w-6 text-muted-foreground hover:text-destructive" onClick={e => { e.stopPropagation(); handleRemoveAdmin(admin.id, admin.profile.full_name); }}><X className="h-3 w-3" /></Button></div>)}</div>}</div>
          <div><p className="text-sm font-medium mb-2">Funcionários</p>{getEnvironmentEmployees(env.id).length === 0 ? <p className="text-sm text-muted-foreground text-center py-4">Nenhum funcionário neste ambiente</p> : <div className="space-y-2">{getEnvironmentEmployees(env.id).map(emp => { const initials = emp.full_name.split(" ").map(n => n[0]).join("").slice(0, 2).toUpperCase(); return <div key={emp.id} className="flex items-center gap-3 p-2 rounded-lg hover:bg-muted/50 cursor-pointer" onClick={() => { setSelectedEmployee(emp); setSelectedEnvId(env.id); setAssignDialogOpen(true); }}><Avatar className="h-8 w-8"><AvatarImage src={emp.avatar_url || undefined} /><AvatarFallback className="text-xs">{initials}</AvatarFallback></Avatar><div className="flex-1 min-w-0"><p className="text-sm font-medium truncate">{emp.full_name}</p><p className="text-xs text-muted-foreground truncate">{emp.email}</p></div><Button variant="ghost" size="sm" className="text-xs">Alterar</Button></div>; })}</div>}</div>
        </CardContent></CollapsibleContent></Collapsible></Card>)}
        {isGlobalAdmin && environments.length > 0 && (() => {
          const totalRevenue = environments.reduce((sum, env) => sum + Number(fortnightRevenue[env.id] ?? env.fortnightly_revenue ?? 0), 0);
          const totalEmployeeCosts = environments.reduce((sum, env) => sum + Number(fortnightCosts[env.id] || 0), 0);
          const totalFreeBalance = totalRevenue - totalEmployeeCosts;
          return <Card className="border-0 shadow-md border-l-4 border-l-primary overflow-hidden">
            <CardContent className="p-4 space-y-3">
              <div className="flex items-center gap-2"><Wallet className="h-5 w-5 text-primary" /><div><CardTitle className="text-base">Saldo livre total</CardTitle><p className="text-xs text-muted-foreground">Soma de todos os ambientes nesta quinzena</p></div></div>
              <p className={cn("text-3xl font-bold tracking-tight", totalFreeBalance < 0 ? "text-destructive" : "text-primary")}>{money(totalFreeBalance)}</p>
              <div className="grid grid-cols-2 gap-2">
                <div className="rounded-lg bg-muted/60 p-3"><p className="text-xs text-muted-foreground">Recebimento total</p><p className="text-sm font-semibold">{money(totalRevenue)}</p></div>
                <div className="rounded-lg bg-muted/60 p-3"><p className="text-xs text-muted-foreground">A pagar a funcionários</p><p className="text-sm font-semibold">{money(totalEmployeeCosts)}</p></div>
              </div>
              <p className="text-xs text-muted-foreground">Inclui todos os ambientes, mesmo quando a lista está filtrada. As escalas do administrador global não são descontadas.</p>
            </CardContent>
          </Card>;
        })()}
      </div>

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}><DialogContent className="sm:max-w-[400px]"><DialogHeader><DialogTitle>{editingEnv ? "Editar Ambiente" : "Novo Ambiente"}</DialogTitle></DialogHeader><div className="space-y-4 py-4"><div className="space-y-2"><Label htmlFor="envName">Nome do Ambiente</Label><Input id="envName" placeholder="Ex: Empresa ABC" value={envName} onChange={e => setEnvName(e.target.value)} />{envName && <p className="text-xs text-muted-foreground">Código: <span className="font-mono">{generateSlug(envName)}</span></p>}</div></div><DialogFooter><Button variant="outline" onClick={() => setDialogOpen(false)}>Cancelar</Button><Button onClick={handleSaveEnvironment} disabled={saving}>{saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}{editingEnv ? "Salvar" : "Criar"}</Button></DialogFooter></DialogContent></Dialog>
      <AlertDialog open={deleteDialogOpen} onOpenChange={setDeleteDialogOpen}><AlertDialogContent><AlertDialogHeader><AlertDialogTitle>Excluir Ambiente?</AlertDialogTitle><AlertDialogDescription>Tem certeza que deseja excluir o ambiente "{deletingEnv?.name}"?{deletingEnv?.employeeCount ? <span className="block mt-2 text-warning">{deletingEnv.employeeCount} funcionário(s) serão desvinculados deste ambiente.</span> : null}</AlertDialogDescription></AlertDialogHeader><AlertDialogFooter><AlertDialogCancel>Cancelar</AlertDialogCancel><AlertDialogAction onClick={handleDeleteEnvironment} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">{saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Excluir</AlertDialogAction></AlertDialogFooter></AlertDialogContent></AlertDialog>
      <Dialog open={assignDialogOpen} onOpenChange={setAssignDialogOpen}><DialogContent className="sm:max-w-[400px]"><DialogHeader><DialogTitle>Alterar Ambiente do Funcionário</DialogTitle></DialogHeader><div className="space-y-4 py-4">{selectedEmployee && <div className="flex items-center gap-3 p-3 bg-muted rounded-lg"><Avatar className="h-10 w-10"><AvatarImage src={selectedEmployee.avatar_url || undefined} /><AvatarFallback>{selectedEmployee.full_name.slice(0, 2).toUpperCase()}</AvatarFallback></Avatar><div><p className="font-medium">{selectedEmployee.full_name}</p><p className="text-sm text-muted-foreground">{selectedEmployee.email}</p></div></div>}<div className="space-y-2"><Label>Ambiente</Label><Select value={selectedEnvId || "none"} onValueChange={val => setSelectedEnvId(val === "none" ? "" : val)}><SelectTrigger><SelectValue placeholder="Selecione um ambiente" /></SelectTrigger><SelectContent><SelectItem value="none">Sem ambiente</SelectItem>{environments.map(env => <SelectItem key={env.id} value={env.id}>{env.name}</SelectItem>)}</SelectContent></Select></div></div><DialogFooter><Button variant="outline" onClick={() => setAssignDialogOpen(false)}>Cancelar</Button><Button onClick={handleAssignEmployee} disabled={saving}>{saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Salvar</Button></DialogFooter></DialogContent></Dialog>
      <Dialog open={adminDialogOpen} onOpenChange={setAdminDialogOpen}><DialogContent className="sm:max-w-[400px]"><DialogHeader><DialogTitle>Adicionar Administrador</DialogTitle></DialogHeader><div className="space-y-4 py-4">{selectedEnvForAdmin && <div className="flex items-center gap-3 p-3 bg-muted rounded-lg"><div className="h-10 w-10 rounded-lg bg-primary/20 flex items-center justify-center"><Building2 className="h-5 w-5 text-primary" /></div><div><p className="font-medium">{selectedEnvForAdmin.name}</p><p className="text-sm text-muted-foreground">Código: {selectedEnvForAdmin.slug}</p></div></div>}<div className="space-y-2"><Label htmlFor="adminEmail">Email do Administrador</Label><Input id="adminEmail" type="email" placeholder="admin@exemplo.com" value={adminEmail} onChange={e => setAdminEmail(e.target.value)} /><p className="text-xs text-muted-foreground">O usuário precisa já estar cadastrado no sistema</p></div></div><DialogFooter><Button variant="outline" onClick={() => setAdminDialogOpen(false)}>Cancelar</Button><Button onClick={handleAddAdmin} disabled={saving}>{saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Adicionar</Button></DialogFooter></DialogContent></Dialog>
    </div>
  );
}
