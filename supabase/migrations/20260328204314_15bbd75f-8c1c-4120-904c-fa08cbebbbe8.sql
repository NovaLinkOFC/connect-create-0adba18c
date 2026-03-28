
-- 1. Create evolution_instances table
CREATE TABLE public.evolution_instances (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  customer_product_id UUID NOT NULL,
  user_id UUID NOT NULL,
  instance_name TEXT NOT NULL,
  evolution_url TEXT NOT NULL DEFAULT 'http://127.0.0.1:8091',
  evolution_apikey TEXT NOT NULL DEFAULT '',
  groq_api_key TEXT,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
  updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
  UNIQUE (customer_product_id, instance_name)
);

-- 2. Enable RLS
ALTER TABLE public.evolution_instances ENABLE ROW LEVEL SECURITY;

-- 3. RLS policies
CREATE POLICY "Admins can manage evolution_instances"
  ON public.evolution_instances FOR ALL
  TO authenticated
  USING (has_role(auth.uid(), 'admin'::app_role))
  WITH CHECK (has_role(auth.uid(), 'admin'::app_role));

CREATE POLICY "Users can manage own evolution_instances"
  ON public.evolution_instances FOR ALL
  TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

-- 4. Trigger for updated_at
CREATE TRIGGER update_evolution_instances_updated_at
  BEFORE UPDATE ON public.evolution_instances
  FOR EACH ROW
  EXECUTE FUNCTION update_updated_at_column();
