// guia.html: página estática; o módulo só monta o botão de conta no topo.
import * as FB from "./firebase.js";

FB.montarTopo().catch(() => null);
