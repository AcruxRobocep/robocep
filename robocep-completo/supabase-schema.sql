-- ROBOCEP - Supabase Database Schema
-- Este arquivo contém todas as tabelas, funções, triggers e RLS para o sistema ROBOCEP

-- =====================================================
-- CONFIGURAÇÕES GERAIS
-- =====================================================

-- Ativar UUID como tipo nativo (se não estiver disponível)
-- CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- =====================================================
-- TABELAS
-- =====================================================

-- Tabela de configuração/metadados
CREATE TABLE IF NOT EXISTS meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

-- Tabela de usuários
CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL CHECK (length(trim(name)) >= 2),
  email TEXT NOT NULL CHECK (length(email) >= 3) COLLATE NOCASE UNIQUE,
  team TEXT NOT NULL DEFAULT '',
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'user' CHECK (role IN ('user', 'admin')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Tabela de sessões (para login)
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Tabela de categorias
CREATE TABLE IF NOT EXISTS categories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  area TEXT NOT NULL CHECK (area IN ('Material', 'Espaço', 'Equipamento', 'Serviços')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS categories_area_name_unique
  ON categories(area, name COLLATE NOCASE);

-- Tabela de recursos
CREATE TABLE IF NOT EXISTS resources (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  area TEXT NOT NULL CHECK (area IN ('Material', 'Espaço', 'Equipamento', 'Serviços')),
  category_id UUID NOT NULL REFERENCES categories(id) ON DELETE RESTRICT,
  group_name TEXT NOT NULL DEFAULT '',
  name TEXT NOT NULL,
  custom_fields JSONB NOT NULL DEFAULT '[]',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS resources_category_idx ON resources(category_id);

-- Tabela de pedidos/solicitações
CREATE TABLE IF NOT EXISTS requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  resource_id UUID REFERENCES resources(id) ON DELETE SET NULL,
  resource_name TEXT NOT NULL,
  area TEXT NOT NULL,
  category_name TEXT NOT NULL DEFAULT '',
  requester TEXT NOT NULL,
  team TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL,
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  purpose TEXT NOT NULL,
  starts_at TEXT NOT NULL DEFAULT '',
  ends_at TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'Pendente' CHECK (status IN ('Pendente', 'Aprovada', 'Recusada')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  reviewed_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS requests_user_idx ON requests(user_id);
CREATE INDEX IF NOT EXISTS requests_status_idx ON requests(status);
CREATE INDEX IF NOT EXISTS requests_created_idx ON requests(created_at);

-- =====================================================
-- FUNÇÕES
-- =====================================================

-- Função para criar hash de senha usando pgcrypto
CREATE OR REPLACE FUNCTION hash_password(password TEXT)
RETURNS TEXT AS $$
BEGIN
  RETURN crypt(password, gen_salt('bf'));
END;
$$ LANGUAGE plpgsql;

-- Função para verificar senha
CREATE OR REPLACE FUNCTION verify_password(password TEXT, hash TEXT)
RETURNS BOOLEAN AS $$
BEGIN
  RETURN password = crypt(password, hash);
END;
$$ LANGUAGE plpgsql;

-- Função para criar token de sessão seguro
CREATE OR REPLACE FUNCTION create_session_token()
RETURNS TEXT AS $$
BEGIN
  RETURN encode(gen_random_bytes(32), 'base64url');
END;
$$ LANGUAGE plpgsql;

-- Função para gerar hash de token de sessão
CREATE OR REPLACE FUNCTION hash_session_token(token TEXT)
RETURNS TEXT AS $$
BEGIN
  RETURN encode(digest(token, 'sha256'), 'hex');
END;
$$ LANGUAGE plpgsql;

-- =====================================================
-- TRIGGERS
-- =====================================================

-- Trigger para atualizar updated_at na tabela resources
CREATE OR REPLACE FUNCTION update_updated_at_column()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER update_resources_updated_at
  BEFORE UPDATE ON resources
  FOR EACH ROW
  EXECUTE FUNCTION update_updated_at_column();

-- =====================================================
-- POLÍTICAS DE SEGURANÇA (RLS)
-- =====================================================

-- Habilitar RLS em todas as tabelas
ALTER TABLE users ENABLE ROW LEVEL SECURITY;
ALTER TABLE sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE resources ENABLE ROW LEVEL SECURITY;
ALTER TABLE requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE meta ENABLE ROW LEVEL SECURITY;

-- Políticas para tabela users
CREATE POLICY users_select_policy ON users
  FOR SELECT USING (true);

CREATE POLICY users_insert_policy ON users
  FOR INSERT WITH CHECK (role = 'admin' AND auth.jwt() IS NOT NULL);

CREATE POLICY users_update_policy ON users
  FOR UPDATE USING (
    role = 'admin' AND auth.jwt() IS NOT NULL
  );

CREATE POLICY users_delete_policy ON users
  FOR DELETE USING (
    role = 'admin' AND auth.jwt() IS NOT NULL
  );

-- Políticas para tabela sessions
CREATE POLICY sessions_select_policy ON sessions
  FOR SELECT USING (auth.jwt() IS NOT NULL);

CREATE POLICY sessions_insert_policy ON sessions
  FOR INSERT WITH CHECK (
    auth.jwt() IS NOT NULL
  );

CREATE POLICY sessions_delete_policy ON sessions
  FOR DELETE USING (
    auth.jwt() IS NOT NULL
  );

-- Políticas para tabela categories (apenas admin)
CREATE POLICY categories_select_policy ON categories
  FOR SELECT USING (role = 'admin' AND auth.jwt() IS NOT NULL);

CREATE POLICY categories_insert_policy ON categories
  FOR INSERT WITH CHECK (role = 'admin' AND auth.jwt() IS NOT NULL);

CREATE POLICY categories_update_policy ON categories
  FOR UPDATE USING (role = 'admin' AND auth.jwt() IS NOT NULL);

CREATE POLICY categories_delete_policy ON categories
  FOR DELETE USING (role = 'admin' AND auth.jwt() IS NOT NULL);

-- Políticas para tabela resources (apenas admin)
CREATE POLICY resources_select_policy ON resources
  FOR SELECT USING (role = 'admin' AND auth.jwt() IS NOT NULL);

CREATE POLICY resources_insert_policy ON resources
  FOR INSERT WITH CHECK (role = 'admin' AND auth.jwt() IS NOT NULL);

CREATE POLICY resources_update_policy ON resources
  FOR UPDATE USING (role = 'admin' AND auth.jwt() IS NOT NULL);

CREATE POLICY resources_delete_policy ON resources
  FOR DELETE USING (role = 'admin' AND auth.jwt() IS NOT NULL);

-- Políticas para tabela requests (usuário vê apenas seus próprios)
CREATE POLICY requests_select_policy ON requests
  FOR SELECT USING (
    role = 'admin' AND auth.jwt() IS NOT NULL
    OR user_id = auth.uid()
  );

CREATE POLICY requests_insert_policy ON requests
  FOR INSERT WITH CHECK (
    auth.jwt() IS NOT NULL
  );

CREATE POLICY requests_update_policy ON requests
  FOR UPDATE USING (
    role = 'admin' AND auth.jwt() IS NOT NULL
  );

CREATE POLICY requests_delete_policy ON requests
  FOR DELETE USING (
    role = 'admin' AND auth.jwt() IS NOT NULL
  );

-- Políticas para tabela meta (apenas admin)
CREATE POLICY meta_select_policy ON meta
  FOR SELECT USING (role = 'admin' AND auth.jwt() IS NOT NULL);

CREATE POLICY meta_insert_policy ON meta
  FOR INSERT WITH CHECK (role = 'admin' AND auth.jwt() IS NOT NULL);

CREATE POLICY meta_update_policy ON meta
  FOR UPDATE USING (role = 'admin' AND auth.jwt() IS NOT NULL);

CREATE POLICY meta_delete_policy ON meta
  FOR DELETE USING (role = 'admin' AND auth.jwt() IS NOT NULL);

-- =====================================================
-- SEED DADOS (DADOS INICIAIS)
-- =====================================================

-- Verificar se já foi seeded
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM meta WHERE key = 'seeded') THEN
    -- Criar admin inicial
    INSERT INTO users (id, name, email, team, password_hash, role, created_at)
    VALUES (
      gen_random_uuid(),
      'Administração ROBOCEP',
      'tomagro@yahoo.com.br',
      'Coordenação',
      hash_password('robocep15'),
      'admin',
      NOW()
    );

    -- Marcar como seeded
    INSERT INTO meta (key, value) VALUES ('seeded', NOW());
  END IF;
END $$;

-- =====================================================
-- FUNÇÕES DE UTILIDADE PARA O BACKEND
-- =====================================================

-- Função para obter ID do usuário logado
CREATE OR REPLACE FUNCTION get_current_user_id()
RETURNS UUID AS $$
DECLARE
  user_id UUID;
BEGIN
  -- Tentar obter do JWT do Supabase Auth
  BEGIN
    user_id := auth.uid();
    RETURN user_id;
  EXCEPTION WHEN OTHERS THEN
    RETURN NULL;
  END;

  -- Fallback para autenticação via sessão (caso necessário)
  -- Esta função é usada quando não há JWT disponível
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;

-- Função para obter email do usuário logado
CREATE OR REPLACE FUNCTION get_current_user_email()
RETURNS TEXT AS $$
DECLARE
  user_email TEXT;
BEGIN
  BEGIN
    user_email := auth.jwt()->>'email';
    RETURN user_email;
  EXCEPTION WHEN OTHERS THEN
    RETURN NULL;
  END;
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;

-- Função para obter nome do usuário logado
CREATE OR REPLACE FUNCTION get_current_user_name()
RETURNS TEXT AS $$
DECLARE
  user_name TEXT;
BEGIN
  BEGIN
    user_name := auth.jwt()->>'full_name';
    RETURN user_name;
  EXCEPTION WHEN OTHERS THEN
    RETURN NULL;
  END;
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;

-- Função para obter papel do usuário logado
CREATE OR REPLACE FUNCTION get_current_user_role()
RETURNS TEXT AS $$
DECLARE
  user_role TEXT;
BEGIN
  BEGIN
    user_role := auth.jwt()->>'role';
    RETURN user_role;
  EXCEPTION WHEN OTHERS THEN
    RETURN 'user';
  END;
  RETURN 'user';
END;
$$ LANGUAGE plpgsql;
