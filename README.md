# ROBOCEP

## Banco de dados

O arquivo `robocep-completo.sql` reúne a criação das tabelas e os 104 recursos iniciais. Execute-o no editor SQL do Supabase. O script pode ser executado novamente para atualizar os recursos iniciais com os valores do arquivo.

## Site e gestão local

- `index.html` abre o catálogo público.
- `admin.html` abre o painel local. Na aba Recursos é possível cadastrar e excluir itens. Na aba Solicitações é possível importar arquivos JSON e registrar a aprovação ou recusa.
- Na aba Arquivos do painel, baixe `catalog.js` para atualizar o catálogo publicado ou um SQL com os dados da gestão para aplicar no banco.

Para preparar uma solicitação, adicione recursos ao rascunho no catálogo e baixe o JSON com os dados do solicitante. Compartilhe o arquivo com a gestão para importação.

## Publicação estática

Publique `index.html`, `style.css`, `app.js`, `catalog.js` e `logo.webp` juntos. Os demais arquivos pertencem ao pacote de trabalho da gestão.

## Limitações

O site e o painel ainda trabalham com arquivos e armazenamento local. Não há conexão automática com o Supabase, cadastro de contas, login ou concessão de acesso administrativo. O SQL cria tabelas de recursos e solicitações, sem contas de usuários.
