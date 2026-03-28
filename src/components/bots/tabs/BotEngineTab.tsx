import { Brain, Eye, EyeOff, Zap, TrendingUp, Sparkles } from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Slider } from '@/components/ui/slider';
import { useState } from 'react';

interface GroqModel {
  value: string;
  label: string;
  description: string;
  category: 'fast' | 'versatile';
}

const GROQ_MODELS: GroqModel[] = [
  { value: 'llama-3.3-70b-versatile', label: 'Llama 3.3 70B', description: 'Mais capaz e versátil', category: 'versatile' },
  { value: 'llama-3.1-70b-versatile', label: 'Llama 3.1 70B', description: 'Grande e versátil', category: 'versatile' },
  { value: 'llama-3.1-8b-instant', label: 'Llama 3.1 8B', description: 'Ultra rápido', category: 'fast' },
  { value: 'llama-3.2-3b-preview', label: 'Llama 3.2 3B', description: 'Compacto e rápido', category: 'fast' },
  { value: 'llama-3.2-1b-preview', label: 'Llama 3.2 1B', description: 'Mais leve possível', category: 'fast' },
  { value: 'mixtral-8x7b-32768', label: 'Mixtral 8x7B', description: 'Multi-experts', category: 'versatile' },
  { value: 'gemma2-9b-it', label: 'Gemma 2 9B', description: 'Google Gemma via Groq', category: 'fast' },
];

const GROQ_CATEGORY_LABELS: Record<string, string> = {
  versatile: '🧠 Versáteis (Mais capazes)',
  fast: '⚡ Rápidos (Menor latência)',
};

type OpenAIModelCategory = 'flagship' | 'mini' | 'reasoning';

interface OpenAIModel {
  value: string;
  label: string;
  description: string;
  category: OpenAIModelCategory;
}

const OPENAI_MODELS: OpenAIModel[] = [
  { value: 'gpt-4o', label: 'GPT-4o', description: 'Multimodal rápido', category: 'flagship' },
  { value: 'gpt-4o-mini', label: 'GPT-4o Mini', description: 'Versão rápida', category: 'mini' },
  { value: 'gpt-3.5-turbo', label: 'GPT-3.5 Turbo', description: 'Econômico', category: 'mini' },
];

const OPENAI_CATEGORY_LABELS: Record<OpenAIModelCategory, string> = {
  flagship: '⭐ Flagship',
  mini: '⚡ Mini (Rápidos)',
  reasoning: '🧠 Reasoning',
};

type GoogleModelCategory = 'chat' | 'image';

interface GoogleModel {
  value: string;
  label: string;
  description: string;
  category: GoogleModelCategory;
}

const GOOGLE_MODELS: GoogleModel[] = [
  { value: 'models/gemini-2.5-pro', label: 'Gemini 2.5 Pro', description: 'Versão estável', category: 'chat' },
  { value: 'models/gemini-2.5-flash', label: 'Gemini 2.5 Flash', description: 'Multimodal rápido', category: 'chat' },
  { value: 'models/gemini-2.0-flash', label: 'Gemini 2.0 Flash', description: 'Rápido', category: 'chat' },
];

const GOOGLE_CATEGORY_LABELS: Record<GoogleModelCategory, string> = {
  chat: '💬 Chat',
  image: '🖼️ Imagem',
};

interface BotEngineTabProps {
  provider: 'openai' | 'google' | 'novalink' | 'groq';
  apiKey: string;
  model: string;
  temperature: number;
  maxTokens: number;
  onProviderChange: (provider: 'openai' | 'google' | 'novalink' | 'groq') => void;
  onApiKeyChange: (key: string) => void;
  onModelChange: (model: string) => void;
  onTemperatureChange: (temp: number) => void;
  onMaxTokensChange: (tokens: number) => void;
}

export function BotEngineTab({
  provider,
  apiKey,
  model,
  temperature,
  maxTokens,
  onProviderChange,
  onApiKeyChange,
  onModelChange,
  onTemperatureChange,
  onMaxTokensChange,
}: BotEngineTabProps) {
  const [showApiKey, setShowApiKey] = useState(false);

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      {/* Provider & Model */}
      <Card className="border-border/50">
        <CardHeader className="pb-4">
          <CardTitle className="flex items-center gap-2 text-lg">
            <Brain className="h-5 w-5 text-primary" />
            Provedor & Modelo
          </CardTitle>
          <CardDescription>Escolha a IA que vai alimentar seu bot</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-2">
            <Label>Provedor de IA</Label>
            <Select value={provider} onValueChange={(v) => onProviderChange(v as any)}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="groq">
                  <span className="flex items-center gap-2">
                    <Zap className="h-4 w-4 text-orange-500" />
                    Groq (Llama 3) — Recomendado
                  </span>
                </SelectItem>
                <SelectItem value="novalink">
                  <span className="flex items-center gap-2">
                    <Sparkles className="h-4 w-4 text-primary" />
                    NovaLink (Créditos inclusos)
                  </span>
                </SelectItem>
                <SelectItem value="openai">
                  <span className="flex items-center gap-2">
                    <Zap className="h-4 w-4 text-green-500" />
                    OpenAI
                  </span>
                </SelectItem>
                <SelectItem value="google">
                  <span className="flex items-center gap-2">
                    <TrendingUp className="h-4 w-4 text-blue-500" />
                    Google Gemini
                  </span>
                </SelectItem>
              </SelectContent>
            </Select>
          </div>

          {/* API Key */}
          {provider === 'novalink' ? (
            <div className="p-3 rounded-lg bg-primary/5 border border-primary/20">
              <p className="text-sm text-primary font-medium">✨ Créditos NovaLink</p>
              <p className="text-xs text-muted-foreground mt-1">
                Usa os créditos da plataforma. Nenhuma chave de API necessária.
              </p>
            </div>
          ) : (
            <div className="space-y-2">
              <Label>API Key</Label>
              <div className="relative">
                <Input
                  type={showApiKey ? 'text' : 'password'}
                  placeholder={
                    provider === 'groq' ? 'gsk_...' :
                    provider === 'openai' ? 'sk-...' : 'AIza...'
                  }
                  value={apiKey}
                  onChange={(e) => onApiKeyChange(e.target.value)}
                  className="pr-10"
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="absolute right-0 top-0 h-full"
                  onClick={() => setShowApiKey(!showApiKey)}
                >
                  {showApiKey ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </Button>
              </div>
              <p className="text-xs text-muted-foreground">
                {provider === 'groq'
                  ? 'Obtenha em console.groq.com/keys'
                  : provider === 'openai'
                    ? 'Obtenha em platform.openai.com/api-keys'
                    : 'Obtenha em aistudio.google.com/apikey'}
              </p>
            </div>
          )}

          {/* Model Selection */}
          <div className="space-y-2">
            <Label>Modelo</Label>
            <Select value={model} onValueChange={onModelChange}>
              <SelectTrigger>
                <SelectValue placeholder="Selecione um modelo" />
              </SelectTrigger>
              <SelectContent className="max-h-[400px]">
                {provider === 'groq' ? (
                  (['versatile', 'fast'] as const).map((category) => {
                    const models = GROQ_MODELS.filter(m => m.category === category);
                    return (
                      <SelectGroup key={category}>
                        <SelectLabel className="bg-muted/50">{GROQ_CATEGORY_LABELS[category]}</SelectLabel>
                        {models.map((m) => (
                          <SelectItem key={m.value} value={m.value}>
                            <span className="flex items-center gap-2">
                              {m.label}
                              <span className="text-xs text-muted-foreground">— {m.description}</span>
                            </span>
                          </SelectItem>
                        ))}
                      </SelectGroup>
                    );
                  })
                ) : provider === 'novalink' ? (
                  <>
                    <SelectGroup>
                      <SelectLabel className="bg-muted/50">🧠 Groq (Llama)</SelectLabel>
                      <SelectItem value="llama-3.3-70b-versatile">Llama 3.3 70B (Recomendado)</SelectItem>
                      <SelectItem value="llama-3.1-8b-instant">Llama 3.1 8B (Rápido)</SelectItem>
                    </SelectGroup>
                    <SelectGroup>
                      <SelectLabel className="bg-muted/50">💬 Gemini</SelectLabel>
                      <SelectItem value="models/gemini-2.5-flash">Gemini 2.5 Flash</SelectItem>
                      <SelectItem value="models/gemini-2.5-pro">Gemini 2.5 Pro</SelectItem>
                    </SelectGroup>
                    <SelectGroup>
                      <SelectLabel className="bg-muted/50">⭐ OpenAI</SelectLabel>
                      <SelectItem value="gpt-4o-mini">GPT-4o Mini</SelectItem>
                      <SelectItem value="gpt-4o">GPT-4o</SelectItem>
                    </SelectGroup>
                  </>
                ) : provider === 'openai' ? (
                  (['flagship', 'mini'] as OpenAIModelCategory[]).map((category) => {
                    const models = OPENAI_MODELS.filter(m => m.category === category);
                    if (!models.length) return null;
                    return (
                      <SelectGroup key={category}>
                        <SelectLabel className="bg-muted/50">{OPENAI_CATEGORY_LABELS[category]}</SelectLabel>
                        {models.map((m) => (
                          <SelectItem key={m.value} value={m.value}>{m.label}</SelectItem>
                        ))}
                      </SelectGroup>
                    );
                  })
                ) : (
                  (['chat'] as GoogleModelCategory[]).map((category) => {
                    const models = GOOGLE_MODELS.filter(m => m.category === category);
                    if (!models.length) return null;
                    return (
                      <SelectGroup key={category}>
                        <SelectLabel className="bg-muted/50">{GOOGLE_CATEGORY_LABELS[category]}</SelectLabel>
                        {models.map((m) => (
                          <SelectItem key={m.value} value={m.value}>{m.label}</SelectItem>
                        ))}
                      </SelectGroup>
                    );
                  })
                )}
              </SelectContent>
            </Select>
          </div>
        </CardContent>
      </Card>

      {/* Parameters */}
      <Card className="border-border/50">
        <CardHeader className="pb-4">
          <CardTitle className="text-lg">Parâmetros do Modelo</CardTitle>
          <CardDescription>Ajuste fino do comportamento da IA</CardDescription>
        </CardHeader>
        <CardContent className="space-y-6">
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <Label>Temperatura (Criatividade)</Label>
              <span className="text-sm font-mono bg-muted px-2.5 py-1 rounded-lg">
                {temperature.toFixed(2)}
              </span>
            </div>
            <Slider
              value={[temperature]}
              onValueChange={([v]) => onTemperatureChange(v)}
              min={0}
              max={1}
              step={0.05}
            />
            <div className="flex justify-between text-xs text-muted-foreground">
              <span>Preciso (0.0)</span>
              <span>Criativo (1.0)</span>
            </div>
          </div>

          <div className="space-y-2">
            <Label>Max Tokens</Label>
            <Input
              type="number"
              value={maxTokens}
              onChange={(e) => onMaxTokensChange(parseInt(e.target.value) || 0)}
              min={100}
              max={128000}
            />
            <p className="text-xs text-muted-foreground">Limite máximo de resposta do modelo</p>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
