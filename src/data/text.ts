// Translate display names only. The original strings identify sequence lanes and event endpoints.
const PARTICIPANTS: Record<string, string> = {
  "API server": "API 服务器",
  "CNI plugin": "CNI 插件",
  "DNS resolver": "DNS 解析器",
  "chart registry": "Chart 仓库",
  "control plane": "控制平面",
  "deployment ctrl": "Deployment 控制器",
  "endpointslice ctrl": "EndpointSlice 控制器",
  "load balancer": "负载均衡器",
  "replicaset ctrl": "ReplicaSet 控制器",
  "web Pods": "web Pod",
  controllers: "控制器",
  kubelets: "kubelet",
  nodes: "节点",
  scheduler: "调度器",
  visitor: "访客",
  you: "你的电脑",
}

export const participant = (name: string) => PARTICIPANTS[name] ?? name

const UPPER = new Set([
  "ACK", "ACME", "API", "ARP", "AWS", "BPF", "CA", "CD", "CDI", "CEL", "CI", "CIDR", "CNI", "CPU", "CRI", "CSR", "CUDA", "DRA", "DNAT", "DNS", "EDS", "FDB", "GET", "GIT", "GPU", "HBONE", "HPA", "HTTP", "IAM", "ID", "IP", "IPAM", "JWT", "KV",
  "L4", "LB", "MAC", "MIG", "MTU", "NVIDIA", "NVML", "OCI", "OIDC", "PCI", "RSA", "SPIFFE", "NAT", "NLB", "NXDOMAIN", "OK", "OOM", "PDB", "PID", "PV", "PVC", "RBAC", "RV", "S3", "SIGTERM", "SNAT", "SNI", "STS", "SYN", "TCP", "TLS",
  "TTL", "UDP", "URL", "VIP", "VM", "VRAM", "VTEP", "VXLAN",
])

const PROPER: Record<string, string> = {
  ADMISSIONREVIEW: "AdmissionReview",
  ANALYSISRUN: "AnalysisRun",
  ANALYSISTEMPLATE: "AnalysisTemplate",
  ARGO: "Argo",
  ARGOCD: "argocd",
  ASSUMEROLEWITHWEBIDENTITY: "AssumeRoleWithWebIdentity",
  APPLYCONFIGURATION: "applyConfiguration",
  AUTHORIZATIONPOLICY: "AuthorizationPolicy",
  CILIUM: "Cilium",
  CLIENTHELLO: "ClientHello",
  CLUSTERIP: "ClusterIP",
  LOADBALANCER: "LoadBalancer",
  CLUSTERISSUER: "ClusterIssuer",
  CERTIFICATEREQUEST: "CertificateRequest",
  CERTIFICATESIGNINGREQUEST: "CertificateSigningRequest",
  CLUSTERROLE: "ClusterRole",
  CLUSTERROLEBINDING: "ClusterRoleBinding",
  CONFIGMAP: "ConfigMap",
  CONTAINERALLOCATEREQUEST: "ContainerAllocateRequest",
  CONTAINERALLOCATERESPONSE: "ContainerAllocateResponse",
  CONTAINERCONFIG: "ContainerConfig",
  COREDNS: "CoreDNS",
  CRASHLOOPBACKOFF: "CrashLoopBackOff",
  CREATECONTAINER: "CreateContainer",
  DAEMONSET: "DaemonSet",
  DAEMONSETS: "DaemonSets",
  DEPLOYMENT: "Deployment",
  DEVICEPLUGIN: "DevicePlugin",
  DNSCONFIG: "dnsConfig",
  EBPF: "eBPF",
  ENDPOINTSLICE: "EndpointSlice",
  ENCRYPT: "Encrypt",
  ENVOY: "Envoy",
  EXECREQUEST: "ExecRequest",
  EXECRESPONSE: "ExecResponse",
  FALCO: "Falco",
  FALCOSIDEKICK: "Falcosidekick",
  GENERATEMANIFEST: "GenerateManifest",
  GENERATINGPOLICY: "GeneratingPolicy",
  GETPREFERREDALLOCATION: "GetPreferredAllocation",
  GITHUB: "GitHub",
  GITOPS: "GitOps",
  GPUS: "GPUs",
  HELM: "Helm",
  GRPC: "gRPC",
  "HTTP/2": "HTTP/2",
  IMAGEPULLBACKOFF: "ImagePullBackOff",
  INGRESS: "Ingress",
  INITCONTAINERS: "initContainers",
  "INGRESS-NGINX": "ingress-nginx",
  "INGRESS-SHIM": "ingress-shim",
  IPS: "IPs",
  IPV4: "IPv4",
  ISTIO: "Istio",
  JOB: "Job",
  JSONPATCH: "JSONPatch",
  KEDA: "KEDA",
  KUSTOMIZE: "Kustomize",
  KYVERNO: "Kyverno",
  REKOR: "Rekor",
  ROLLOUT: "Rollout",
  FULCIO: "Fulcio",
  SIGSTORE: "Sigstore",
  COSIGN: "cosign",
  LET: "Let",
  LIMITRANGE: "LimitRange",
  LIMITRANGER: "LimitRanger",
  LISTANDWATCH: "ListAndWatch",
  MI: "Mi",
  MTLS: "mTLS",
  MUTATINGPOLICY: "MutatingPolicy",
  NAMESPACE: "Namespace",
  NETWORKPOLICY: "NetworkPolicy",
  NAMESPACECONTENTREMAINING: "NamespaceContentRemaining",
  NAMESPACEFINALIZERSREMAINING: "NamespaceFinalizersRemaining",
  NEWACCOUNT: "newAccount",
  NODEPORT: "NodePort",
  NODERESTRICTION: "NodeRestriction",
  OOMKILLED: "OOMKilled",
  OUTOFSYNC: "OutOfSync",
  PEERAUTHENTICATION: "PeerAuthentication",
  PERSISTENTVOLUMECLAIM: "PersistentVolumeClaim",
  PODDISRUPTIONBUDGET: "PodDisruptionBudget",
  POD: "Pod",
  PODS: "Pods",
  PUTOBJECT: "PutObject",
  POLICYREPORT: "PolicyReport",
  PODSECURITY: "PodSecurity",
  PROMETHEUS: "Prometheus",
  PROMETHEUSRULE: "PrometheusRule",
  PROMQL: "PromQL",
  POSTGRES: "Postgres",
  RABBITMQ: "RabbitMQ",
  PRESTOP: "preStop",
  REGISTERREQUEST: "RegisterRequest",
  REPLICASET: "ReplicaSet",
  RESOURCEQUOTA: "ResourceQuota",
  ROLEBINDING: "RoleBinding",
  SECURITYCONTEXT: "securityContext",
  SERVICEACCOUNT: "ServiceAccount",
  SERVICEMONITOR: "ServiceMonitor",
  ALERTMANAGER: "Alertmanager",
  SERVICES: "Services",
  SCALEDJOB: "ScaledJob",
  SCALEDOBJECT: "ScaledObject",
  SLACK: "Slack",
  STATEFULSET: "StatefulSet",
  TOKENREQUEST: "TokenRequest",
  TALON: "Talon",
  TOKENREVIEW: "TokenReview",
  UPDATEREQUEST: "UpdateRequest",
  VAULT: "Vault",
  WEBSOCKET: "WebSocket",
  "SPEC.EPHEMERALCONTAINERS": "spec.ephemeralContainers",
  VALIDATINGPOLICY: "ValidatingPolicy",
  VIRTUALSERVICE: "VirtualService",
  VLLM: "vLLM",
  XDS: "xDS",
  XID: "Xid",
}

/** Words that are names written in lower case, so they never get a capital, even first. */
const lowerName = (word: string) => /\d|[()_.]|:\S|^(etcd|istiod|ztunnel|mTLS|xDS|kubelet|kubeadm|kubectl|etcdctl|etcdutl|kube-|flannel|eth|veth|cni|cali|runc|iptables|ndots|overlayfs|cgroups|clone|pivot|vault-|argocd-|repo-server|cert-manager|ingress-nginx|ingress-shim|ls-remote|\/)/.test(word)

/**
 * The lessons write step and event titles in capitals. This turns them into sentence case
 * and keeps acronyms (DNS, VXLAN) and Kubernetes kinds (Pod, ConfigMap) as they are written.
 */
export function sentence(title: string): string {
  if (/[a-z\p{Script=Han}]/u.test(title)) return title
  let first = true
  return title.replace(/[A-Z0-9][A-Z0-9'’_./:()-]*/g, (token) => {
    const [, word, rest] = /^(.*?)((?:['’]S)?)$/.exec(token)!
    const tail = rest.toLowerCase()
    let out =
      PROPER[word] ??
      word
        .split("-")
        .map((part) => (UPPER.has(part) ? part : (PROPER[part] ?? part.toLowerCase())))
        .join("-")
    if (first && /^[a-z]/.test(out) && !lowerName(out)) out = out[0].toUpperCase() + out.slice(1)
    first = false
    return out + tail
  })
}
