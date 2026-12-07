// Dados da empresa TaperPass. ⚠️ FICTÍCIOS por enquanto (pedido do Lucas): trocar antes de produção.
export const PLATFORM = {
  name: "TaperPass",
  cnpj: process.env.TAPERPASS_CNPJ ?? "11.222.333/0001-81",           // FICTÍCIO (CNPJ de teste)
  pixKey: process.env.TAPERPASS_PIX_KEY ?? "pix-ficticio@taperpass.dev", // FICTÍCIA
  supportEmail: process.env.TAPERPASS_SUPPORT_EMAIL ?? "suporte@taperpass.dev",
};
export const PLATFORM_IS_PLACEHOLDER = !process.env.TAPERPASS_CNPJ || !process.env.TAPERPASS_PIX_KEY;
