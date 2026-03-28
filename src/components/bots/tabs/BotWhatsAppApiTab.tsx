import { useState, useEffect, useCallback } from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import {
  MessageCircle, Loader2, CheckCircle2,
  RefreshCw, Smartphone, QrCode, Webhook, Trash2, Wifi, WifiOff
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
  const [settingWebhook, setSettingWebhook] = useState(false);
  const [checkingStatus, setCheckingStatus] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [qrCodeBase64, setQrCodeBase64] = useState<string | null>(null);
  const [pairingCode, setPairingCode] = useState<string | null>(null);
  const [instanceState, setInstanceState] = useState<InstanceState>('none');
  const [webhookConfigured, setWebhookConfigured] = useState(false);
  const [hasInstance, setHasInstance] = useState(false);
  const [instanceName, setInstanceName] = useState('');

  // Load existing instance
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
      }
    })();
  }, [customerProductId]);

  const invokeManager = useCallback(async (action: string, extra: Record<string, string> = {}) => {
    const { data, error } = await (supabase as any).functions.invoke('evolution-instance-manager', {
      body: { action, customer_product_id: customerProductId, ...extra },
    });
    if (error) throw error;
    if (data?.error) throw new Error(data.details || data.error);
    return data;
  }, [customerProductId]);

  // ─── Quick Setup (1 click) ─────────────────────────────────────
  const handleQuickSetup = async () => {
    setCreating(true);
    try {
      // Step 1: Create instance (name auto-generated from email on server)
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
      if (qrData?.status === 'open') setInstanceState('open');

      // Step 3: Setup webhook
      await invokeManager('setup_webhook');
      setWebhookConfigured(true);

      toast({
        title: '🚀 Tudo pronto!',
        description: 'Escaneie o QR Code com o WhatsApp para ativar o bot.',
      });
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
      }
      if (data?.pairingCode) setPairingCode(data.pairingCode);
      if (data?.status === 'open') {
        setInstanceState('open');
        toast({ title: '✅ WhatsApp já conectado!' });
      } else {
        toast({ title: 'QR Code gerado!', description: 'Escaneie com o WhatsApp.' });
      }
    } catch (e: any) {
      toast({ title: 'Erro ao gerar QR Code', description: e.message, variant: 'destructive' });
    } finally {
      setLoadingQr(false);
    }
  };

  // ─── Check Status ──────────────────────────────────────────────
  const handleCheckStatus = async () => {
    setCheckingStatus(true);
    try {
      const data = await invokeManager('status');
      const state = data?.state?.toLowerCase() || 'unknown';
      setInstanceState(state === 'open' ? 'open' : state === 'close' ? 'close' : 'connecting');

      if (state === 'open') {
        setQrCodeBase64(null);
        toast({ title: '✅ WhatsApp conectado!' });
      } else {
        toast({
          title: `Status: ${state}`,
          description: state === 'close' ? 'Desconectado. Gere novo QR Code.' : 'Aguardando conexão...',
        });
      }
    } catch (e: any) {
      toast({ title: 'Erro ao verificar', description: e.message, variant: 'destructive' });
    } finally {
      setCheckingStatus(false);
    }
  };

  // ─── Setup Webhook ─────────────────────────────────────────────
  const handleSetupWebhook = async () => {
    setSettingWebhook(true);
    try {
      await invokeManager('setup_webhook');
      setWebhookConfigured(true);
      toast({ title: '✅ Motor de IA ativado!', description: 'O bot vai responder automaticamente.' });
    } catch (e: any) {
      toast({ title: 'Erro', description: e.message, variant: 'destructive' });
    } finally {
      setSettingWebhook(false);
    }
  };

  // ─── Delete Instance ───────────────────────────────────────────
  const handleDeleteInstance = async () => {
    setDeleting(true);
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
    connecting: { text: 'Aguardando QR', color: 'text-orange-500 border-orange-500/30' },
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
              <Button onClick={handleGetQrCode} disabled={loadingQr} variant="outline" className="gap-2">
                {loadingQr ? <Loader2 className="h-4 w-4 animate-spin" /> : <QrCode className="h-4 w-4" />}
                {loadingQr ? 'Gerando...' : 'Gerar QR Code'}
              </Button>

              <Button onClick={handleCheckStatus} disabled={checkingStatus} variant="outline" className="gap-2">
                {checkingStatus ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
                Verificar Status
              </Button>

              <Button
                onClick={handleSetupWebhook}
                disabled={settingWebhook}
                variant={webhookConfigured ? 'outline' : 'default'}
                className="gap-2"
              >
                {settingWebhook ? <Loader2 className="h-4 w-4 animate-spin" /> : <Webhook className="h-4 w-4" />}
                {settingWebhook ? 'Ativando...' : webhookConfigured ? '✅ IA Ativa' : 'Ativar Motor de IA'}
              </Button>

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
                <p className="text-xs text-muted-foreground text-center max-w-sm">
                  Abra o WhatsApp → Menu (⋮) → Aparelhos conectados → Conectar aparelho → Escaneie o QR Code.
                  Após escanear, clique em "Verificar Status".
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
                    {webhookConfigured
                      ? 'O motor de IA está ativo e respondendo mensagens automaticamente.'
                      : 'Clique em "Ativar Motor de IA" para habilitar as respostas automáticas.'}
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
                    Todas as mensagens recebidas serão processadas automaticamente pelo motor neural.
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
              { step: '2', text: 'Escaneie o QR Code com o WhatsApp que será usado pelo bot', done: instanceState === 'open' },
              { step: '3', text: 'O motor de IA é ativado automaticamente — o bot já começa a funcionar!', done: webhookConfigured },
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
