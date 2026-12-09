# Padrão de arquitetura

O backend é a fonte de verdade das regras de negócio. Autorize cada operação na API, valide as entradas e aplique invariantes no servidor. Resolva no backend os valores padrão de negócio, as transições de estado, as datas oficiais, os cálculos de métricas e as agregações de relatórios. Persista alterações relacionadas de forma atômica.

O frontend envia a intenção do usuário e renderiza os resultados, erros e ações permitidas retornados pela API. Formatação visual, estado de interface e interações locais ficam no frontend. A validação de interface pode oferecer retorno imediato e deve ser acompanhada de validação independente na API.

Aplique este padrão a novas funcionalidades e em revisões. Para adotar o padrão em outros projetos, inclua esta diretriz no arquivo AGENTS.md de cada repositório ou nas instruções compartilhadas da equipe.
