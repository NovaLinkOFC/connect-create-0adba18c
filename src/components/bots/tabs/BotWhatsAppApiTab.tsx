import { useState, useEffect, useCallback, useRef } from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import {
  MessageCircle, Loader2, CheckCircle2,
  Smartphone, QrCode, Webhook, Trash2, Wifi, WifiOff
} from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import { supabase } from '@/integrations/supabase/client';

interface BotWhatsAppApiTabProps {
  customerProductId: string;
  isConnected: boolean;
  instanceId: string;
  token: string;
  phoneNumber: string;
  onInstanceIdChange: (v: string) => void;
  onTokenChange: (v: string) => void;
  onPhoneNumberChange: (v: string) => void;
  onConnectionChange: (connected: boolean) => void;
}

type InstanceState = 'none' | 'created' | 'connecting' | 'open' | 'close';

export function BotWhatsAppApiTab({
  customerProductId,
  isConnected,
  onInstanceIdChange,
  onTokenChange,
  onConnectionChange,
}: BotWhatsAppApiTabProps) {
  const { toast } = useToast();

  const [creating, setCreating] = useState(false);
  const [loadingQr, setLoadingQr] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [qrCodeBase64, setQrCodeBase64] = useState<string | null>(null);
  const [pairingCode, setPairingCode] = useState<string | null>(null);
  const [instanceState, setInstanceState] = useState<InstanceState>('none');
  const [webhookConfigured, setWebhookConfigured] = useState(false);
  const [hasInstance, setHasInstance] = useState(false);
  const [instanceName, setInstanceName] = useState('');
  const [pollingStatus, setPollingStatus] = useState(false);

  const pollingRef = useRef<ReturnType<typeof setInterval> | null>(null);

  // Load existing instance & check initial status
  useEffect(() => {
    if (!customerProductId) return;
    (async () => {
      const { data } = await (supabase as any)
        .from('evolution_instances')
        .select('instance_name, is_active')
        .eq('customer_product_id', customerProductId)
        .eq('is_active', true)
        .maybeSingle();
      if (data) {
        setInstanceName(data.instance_name || '');
        onInstanceIdChange(data.instance_name || '');
        setHasInstance(true);
        onConnectionChange(true);
        // Check status silently
        checkStatusSilent();
      }
    })();
  }, [customerProductId]);

  // Cleanup polling on unmount
  useEffect(() => {
    return () => {
      if (pollingRef.current) clearInterval(pollingRef.current);
    };
  }, []);

  const invokeManager = useCallback(async (action: string, extra: Record<string, string> = {}) => {
    const { data, error } = await (supabase as any).functions.invoke('evolution-instance-manager', {
      body: { action, customer_product_id: customerProductId, ...extra },
    });
    if (error) throw error;
    if (data?.error) throw new Error(data.details || data.error);
    return data;
  }, [customerProductId]);

  // Silent status check (no toasts, no error display)
  const checkStatusSilent = useCallback(async () => {
    try {
      const data = await invokeManager('status');
      const state = data?.state?.toLowerCase() || 'unknown';
      
      if (state === 'open') {
        setInstanceState('open');
        setQrCodeBase64(null);
        setPairingCode(null);
        stopPolling();
        // Auto-configure webhook when connected
        await configureWebhookSilent();
        return true; // connected
      } else if (state === 'close') {
        setInstanceState('close');
      } else {
        setInstanceState('connecting');
      }
      return false;
    } catch {
      return false;
    }
  }, [invokeManager]);

  // Silent webhook configuration
  const configureWebhookSilent = useCallback(async () => {
    if (webhookConfigured) return;
    try {
      await invokeManager('setup_webhook');
      setWebhookConfigured(true);
    } catch (e) {
      console.error('Webhook auto-config failed:', e);
    }
  }, [invokeManager, webhookConfigured]);

  // Start polling for connection status every 5 seconds
  const startPolling = useCallback(() => {
    if (pollingRef.current) return; // already polling
    setPollingStatus(true);
    
    pollingRef.current = setInterval(async () => {
      const connected = await checkStatusSilent();
      if (connected) {
        stopPolling();
        toast({
          title: '✅ WhatsApp conectado!',
          description: 'Motor de IA ativado automaticamente. O bot já está respondendo.',
        });
      }
    }, 5000);
  }, [checkStatusSilent, toast]);

  const stopPolling = useCallback(() => {
    if (pollingRef.current) {
      clearInterval(pollingRef.current);
      pollingRef.current = null;
    }
    setPollingStatus(false);
  }, []);

  // ─── Quick Setup (1 click) ─────────────────────────────────────
  const handleQuickSetup = async () => {
    setCreating(true);
    try {
      // Step 1: Create instance
      const createData = await invokeManager('create_instance');
      setHasInstance(true);
      setInstanceName(createData?.instance_name || '');
      onInstanceIdChange(createData?.instance_name || '');
      onConnectionChange(true);

      // Step 2: Get QR
      const qrData = await invokeManager('connect');
      if (qrData?.qrcode) {
        setQrCodeBase64(qrData.qrcode);
        setInstanceState('connecting');
      }
      if (qrData?.pairingCode) setPairingCode(qrData.pairingCode);
      
      if (qrData?.status === 'open') {
        setInstanceState('open');
        await configureWebhookSilent();
        toast({
          title: '✅ WhatsApp já conectado!',
          description: 'Motor de IA ativado automaticamente.',
        });
      } else {
        // Start polling for connection
        startPolling();
        toast({
          title: '📱 QR Code gerado!',
          description: 'Escaneie com o WhatsApp. A conexão será detectada automaticamente.',
        });
      }
    } catch (e: any) {
      toast({
        title: 'Erro na configuração',
        description: e.message || 'Tente novamente.',
        variant: 'destructive',
      });
    } finally {
      setCreating(false);
    }
  };

  // ─── Connect / QR Code ─────────────────────────────────────────
  const handleGetQrCode = async () => {
    setLoadingQr(true);
    setQrCodeBase64(null);
    setPairingCode(null);
    try {
      const data = await invokeManager('connect');
      if (data?.qrcode) {
        setQrCodeBase64(data.qrcode);
        setInstanceState('connecting');
        // Start auto-polling
        startPolling();
        toast({ title: '📱 QR Code gerado!', description: 'Escaneie com o WhatsApp.' });
      }
      if (data?.pairingCode) setPairingCode(data.pairingCode);
      if (data?.status === 'open') {
        setInstanceState('open');
        setQrCodeBase64(null);
        await configureWebhookSilent();
        toast({ title: '✅ WhatsApp já conectado!' });
      }
    } catch (e: any) {
      toast({ title: 'Erro ao gerar QR Code', description: e.message, variant: 'destructive' });
    } finally {
      setLoadingQr(false);
    }
  };

  // ─── Delete Instance ───────────────────────────────────────────
  const handleDeleteInstance = async () => {
    setDeleting(true);
    stopPolling();
    try {
      await invokeManager('delete_instance');
      setHasInstance(false);
      setInstanceState('none');
      setQrCodeBase64(null);
      setPairingCode(null);
      setWebhookConfigured(false);
      setInstanceName('');
      onConnectionChange(false);
      toast({ title: 'Instância removida' });
    } catch (e: any) {
      toast({ title: 'Erro', description: e.message, variant: 'destructive' });
    } finally {
      setDeleting(false);
    }
  };

  const stateLabel: Record<string, { text: string; color: string }> = {
    none: { text: 'Sem conexão', color: 'text-muted-foreground border-muted-foreground/30' },
    created: { text: 'Criada', color: 'text-yellow-500 border-yellow-500/30' },
    connecting: { text: 'Aguardando conexão', color: 'text-orange-500 border-orange-500/30' },
    open: { text: 'Conectado', color: 'text-green-500 border-green-500/30' },
    close: { text: 'Desconectado', color: 'text-red-500 border-red-500/30' },
  };

  const currentState = stateLabel[instanceState] || stateLabel.none;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-xl font-semibold flex items-center gap-2">
            <div className="w-8 h-8 rounded-lg bg-green-500/10 flex items-center justify-center">
              <Smartphone className="h-4 w-4 text-green-500" />
            </div>
            Conexão WhatsApp
          </h2>
          <p className="text-sm text-muted-foreground mt-1">
            Conecte o WhatsApp do seu negócio ao motor de IA com 1 clique.
          </p>
        </div>
        <Badge variant="outline" className={`gap-1 ${currentState.color}`}>
          {instanceState === 'open' ? <Wifi className="h-3 w-3" /> : <WifiOff className="h-3 w-3" />}
          {currentState.text}
          {pollingStatus && instanceState !== 'open' && (
            <Loader2 className="h-3 w-3 animate-spin ml-1" />
          )}
        </Badge>
      </div>

      {/* Quick Setup — no instance yet */}
      {!hasInstance && (
        <Card className="border-primary/30 bg-primary/5">
          <CardContent className="pt-6 pb-6">
            <div className="flex flex-col items-center gap-4 text-center">
              <div className="w-16 h-16 rounded-full bg-primary/10 flex items-center justify-center">
                <MessageCircle className="h-8 w-8 text-primary" />
              </div>
              <div className="space-y-2 max-w-md">
                <h3 className="text-lg font-semibold">Ative seu WhatsApp Bot</h3>
                <p className="text-sm text-muted-foreground leading-relaxed">
                  Clique no botão abaixo para configurar tudo automaticamente.
                  Em seguida, basta escanear o QR Code com o WhatsApp.
                </p>
              </div>
              <Button
                onClick={handleQuickSetup}
                disabled={creating}
                size="lg"
                className="gap-2 mt-2"
              >
                {creating ? (
                  <Loader2 className="h-5 w-5 animate-spin" />
                ) : (
                  <MessageCircle className="h-5 w-5" />
                )}
                {creating ? 'Configurando...' : '🚀 Conectar WhatsApp'}
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Instance Actions — after created */}
      {hasInstance && (
        <Card className="border-border/50">
          <CardHeader>
            <CardTitle className="text-base flex items-center gap-2">
              <Smartphone className="h-4 w-4 text-green-500" />
              Gerenciar Conexão
            </CardTitle>
            <CardDescription>
              Instância: <code className="text-xs bg-muted px-2 py-0.5 rounded">{instanceName}</code>
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex flex-wrap gap-3">
              {instanceState !== 'open' && (
                <Button onClick={handleGetQrCode} disabled={loadingQr} variant="outline" className="gap-2">
                  {loadingQr ? <Loader2 className="h-4 w-4 animate-spin" /> : <QrCode className="h-4 w-4" />}
                  {loadingQr ? 'Gerando...' : 'Gerar QR Code'}
                </Button>
              )}

              <Button
                variant="ghost"
                onClick={handleDeleteInstance}
                disabled={deleting}
                className="gap-2 text-destructive hover:text-destructive"
              >
                {deleting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}
                {deleting ? 'Removendo...' : 'Desconectar'}
              </Button>
            </div>

            {/* QR Code Display */}
            {qrCodeBase64 && instanceState !== 'open' && (
              <div className="flex flex-col items-center gap-4 p-6 rounded-xl border border-border/50 bg-card">
                <p className="text-sm font-medium text-center">
                  📱 Escaneie o QR Code abaixo com o WhatsApp
                </p>
                <div className="bg-white p-4 rounded-xl shadow-lg">
                  <img
                    src={qrCodeBase64.startsWith('data:') ? qrCodeBase64 : `data:image/png;base64,${qrCodeBase64}`}
                    alt="QR Code WhatsApp"
                    className="w-64 h-64 object-contain"
                  />
                </div>
                {pairingCode && (
                  <div className="text-center space-y-1">
                    <p className="text-xs text-muted-foreground">Ou use o código de pareamento:</p>
                    <code className="text-lg font-bold tracking-widest text-primary">{pairingCode}</code>
                  </div>
                )}
                <div className="flex items-center gap-2 text-xs text-muted-foreground">
                  <Loader2 className="h-3 w-3 animate-spin" />
                  Verificando conexão automaticamente...
                </div>
                <p className="text-xs text-muted-foreground text-center max-w-sm">
                  Abra o WhatsApp → Menu (⋮) → Aparelhos conectados → Conectar aparelho → Escaneie o QR Code.
                </p>
              </div>
            )}

            {/* Connected */}
            {instanceState === 'open' && (
              <div className="flex items-center gap-3 p-4 rounded-lg border border-green-500/20 bg-green-500/5">
                <CheckCircle2 className="h-6 w-6 text-green-500 shrink-0" />
                <div>
                  <p className="text-sm font-medium text-green-600">WhatsApp conectado com sucesso!</p>
                  <p className="text-xs text-muted-foreground">
                    O motor de IA está ativo e respondendo mensagens automaticamente.
                  </p>
                </div>
              </div>
            )}

            {/* Webhook status */}
            {webhookConfigured && (
              <div className="flex items-center gap-3 p-4 rounded-lg border border-primary/20 bg-primary/5">
                <Webhook className="h-5 w-5 text-primary shrink-0" />
                <div>
                  <p className="text-sm font-medium">Motor de IA ativo</p>
                  <p className="text-xs text-muted-foreground">
                    Todas as mensagens recebidas serão processadas automaticamente pelo motor neural com suas configurações.
                  </p>
                </div>
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* Steps guide */}
      <Card className="border-border/50">
        <CardHeader>
          <CardTitle className="text-base">Como funciona</CardTitle>
        </CardHeader>
        <CardContent>
          <ol className="space-y-3 text-sm">
            {[
              { step: '1', text: 'Clique em "Conectar WhatsApp" para iniciar a configuração automática', done: hasInstance },
              { step: '2', text: 'Escaneie o QR Code — a conexão é detectada automaticamente', done: instanceState === 'open' },
              { step: '3', text: 'O motor de IA e webhook são ativados automaticamente ao conectar', done: webhookConfigured },
            ].map((item) => (
              <li key={item.step} className="flex items-start gap-3">
                <span className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-bold ${
                  item.done ? 'bg-green-500/20 text-green-500' : 'bg-primary/10 text-primary'
                }`}>
                  {item.done ? '✓' : item.step}
                </span>
                <span className={`leading-relaxed ${item.done ? 'text-muted-foreground line-through' : 'text-muted-foreground'}`}>
                  {item.text}
                </span>
              </li>
            ))}
          </ol>
        </CardContent>
      </Card>
    </div>
  );
}
