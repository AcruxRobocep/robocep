# ROBOCEP

Central de recursos do ROBOCEP com cadastro de usuários, login, envio de pedidos ao administrador e painel administrativo completo.

O site não funciona mais como uma página estática isolada: ele precisa do servidor incluído neste projeto. O servidor não tem dependências externas e usa um banco SQLite criado automaticamente.

## Início rápido

Requisito: Node.js 22.13 ou superior (testado com Node.js 24).

No Windows, dê dois cliques em `iniciar.bat`. Ele procura o Node.js, inicia o servidor e abre o site no navegador.

Pelo terminal:

```powershell
npm start
```

Ou diretamente:

```powershell
node server.js
```

Depois acesse **http://localhost:3000/**.

O banco é criado no primeiro início em `data/robocep.db`, já com o catálogo inicial de 104 recursos e a conta administradora.

## Acesso do administrador

- **E-mail:** tomagro@yahoo.com.br
- **Senha:** robocep15

Ao entrar com essa conta, o administrador é levado automaticamente para o painel administrativo. A aba **Pedidos** já abre mostrando todas as solicitações recebidas.

### Trocar a senha do administrador

A senha padrão está no código porque foi definida no pedido inicial. Para trocar, pare o servidor e execute no PowerShell, na pasta do projeto:

```powershell
$env:ADMIN_PASSWORD = "uma-senha-forte-aqui"
node server.js
```

Na inicialização, a senha do administrador existente é atualizada. Depois disso, a nova senha permanece salva mesmo reiniciando sem a variável. Em produção, use uma senha forte, HTTPS e não exponha o site diretamente sem proteção.

## O que cada pessoa pode fazer

- **Visitante:** vê apenas a tela de entrada; o catálogo e os pedidos ficam bloqueados até criar uma conta ou entrar.
- **Usuário cadastrado:** navega pelo catálogo, filtra por área, categoria ou busca, faz pedidos e acompanha o status em **Meus pedidos**.
- **Administrador:** vê todos os pedidos, aprova ou recusa solicitações, cadastra/edita/exclui materiais e serviços, cria/exclui categorias, cria/remove campos personalizados em cada cadastro e concede ou remove a função de administrador de outras pessoas.

Os pedidos são enviados diretamente ao servidor e aparecem no painel do administrador, sem download ou importação de arquivos. O painel atualiza a lista de pedidos automaticamente a cada 10 segundos e também pelo botão **Atualizar**.

## Painel administrativo

### Pedidos

- Lista todas as solicitações, com solicitante, equipe, e-mail, item, quantidade, finalidade, período e datas.
- Filtra por status: todos, pendentes, aprovados ou recusados.
- Permite **Aceitar** ou **Recusar** pedidos pendentes.

### Materiais e serviços

- Cadastro de itens com área, categoria, grupo e nome.
- Edição e exclusão de itens já cadastrados.
- **Campos personalizados:** o administrador adiciona quantos campos quiser em cada cadastro, informando o título e, se quiser, o conteúdo. Também pode remover campos durante a edição. Os campos ficam visíveis na página do item no catálogo.

### Categorias

- Criação e exclusão de categorias por área.
- Ao excluir uma categoria que possui itens, eles são movidos automaticamente para a categoria **Sem categoria** da mesma área, sem perder os cadastros.
- A categoria **Sem categoria** não pode ser excluída enquanto estiver em uso.

### Usuários

- Lista todas as pessoas cadastradas.
- Permite transformar qualquer outra conta em administradora ou remover essa função.
- O administrador não consegue alterar a própria função, e sempre deve existir pelo menos um administrador.

## Dados, backup e reinício

- Banco: `data/robocep.db` (SQLite).
- Para fazer backup, pare o servidor e copie o arquivo `data/robocep.db`.
- Para zerar o site e voltar ao catálogo inicial, pare o servidor e apague `data/robocep.db`, `data/robocep.db-wal` e `data/robocep.db-shm` (se existirem). Ao iniciar novamente, o banco será recriado com o catálogo inicial e a conta administradora padrão.
- Para usar outro local de banco, defina a variável de ambiente `ROBOCEP_DB` com o caminho desejado.

## Publicar na rede ou na internet

Por padrão o servidor escuta somente em `127.0.0.1` (apenas este computador). Para liberar o acesso na rede local:

```powershell
$env:HOST = "0.0.0.0"
$env:PORT = "3000"
node server.js
```

Em seguida, outros dispositivos da mesma rede acessam `http://IP-DO-COMPUTADOR:3000/`. Pode ser necessário liberar a porta no firewall do Windows.

Para internet, publique o projeto em um serviço que execute Node.js e faça proxy HTTPS para a porta do servidor. Não use a senha administradora padrão em um site público.

## Configuração

- `PORT`: porta do servidor (padrão `3000`).
- `HOST`: endereço de escuta (padrão `127.0.0.1`).
- `ROBOCEP_DB`: caminho do banco SQLite (padrão `data/robocep.db`).
- `ADMIN_PASSWORD`: quando definida, atualiza a senha do administrador na inicialização.

## Estrutura do projeto

| Arquivo | Função |
| --- | --- |
| `server.js` | Servidor HTTP, arquivos estáticos, segurança, sessões e API. |
| `database.js` | Estrutura do banco SQLite, senhas, sessões e leitura do catálogo. |
| `index.html`, `style.css`, `app.js` | Tela de entrada, catálogo e pedidos do usuário. |
| `admin.html`, `admin.css`, `admin.js` | Painel administrativo. |
| `api.js` | Funções compartilhadas de requisição, datas e busca. |
| `catalog.js` | Dados do catálogo inicial usados somente na criação do banco. |
| `tests/api.test.js` | Testes automatizados dos fluxos principais da API. |
| `iniciar.bat` | Atalho para iniciar o servidor no Windows. |

## Testes

```powershell
npm test
```

Ou:

```powershell
node tests/api.test.js
```

Os testes cobrem cadastro, login, bloqueio de acesso, envio de pedidos, análise pelo administrador, campos personalizados, categorias, edição/exclusão de itens, promoção/remoção de administradores e encerramento de sessão.
