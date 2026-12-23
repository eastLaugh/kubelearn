import { describe, expect, test } from "vitest"
import { createdBy, lanesOf, podsAt, resourcesAt, timeline } from "../playback"
import { ACTORS, actorById, expand, floorFor, FLOORS, GROUPS, groundRoute, workloadNodes } from "../scene/world"
import { surfaceAfter, transitionAfter } from "../scene/transition"
import { LESSONS, lessonById } from "./lessons"

const playable = LESSONS.filter((l) => l.steps.length)

test("all lessons have Chinese text, including narration and notes", () => {
  for (const lesson of LESSONS) {
    expect(lesson.lang, lesson.id).toBe("zh-CN")
    const prose = [lesson.title, lesson.seo.description, lesson.overview.body, lesson.summary?.body, ...lesson.steps.map((step) => step.body)]
    for (const event of timeline(lesson).events) {
      prose.push(event.says)
      if (event.note) prose.push(event.note)
    }
    for (const text of prose) expect(text, lesson.id).toMatch(/\p{Script=Han}/u)
  }
})

test("the diagram explains each component and group in Chinese", () => {
  for (const item of [...ACTORS, ...GROUPS]) expect(item.about, item.id).toMatch(/\p{Script=Han}/u)
})

test("lesson ids are unique", () => {
  const ids = LESSONS.map((l) => l.id)
  expect(new Set(ids).size).toBe(ids.length)
})

test("every lesson is written", () => {
  expect(LESSONS.map((l) => l.id)).toEqual([
    "deploy-an-app", "request-finds-pod", "rolling-update", "canary-rollout", "argocd-gitops", "helm-install",
    "pod-to-pod-same-node", "pod-to-pod-across-nodes", "pod-calls-service",
    "dns-in-cluster", "loadbalancer-service", "ingress-gateway", "network-policy", "cilium-ebpf", "service-mesh-istio",
    "starting-a-container", "image-pull", "probes-restarts", "init-sidecars",
    "oom-killed", "logs-exec-port-forward", "mounting-volume", "gpu-device-plugin", "list-and-watch",
    "the-scheduler", "pending-pod", "stuck-namespace", "reconcile-loops", "node-goes-dark", "node-joins", "draining-a-node", "upgrading-the-cluster", "etcd-backup-restore", "how-gke-works",
    "graceful-shutdown", "prometheus-scrape", "autoscaling", "keda-scale-to-zero", "model-server-startup", "configmaps-secrets",
    "statefulset-storage", "jobs-cronjobs", "rbac-tokens", "pod-cloud-credentials", "vault-agent-injector", "cert-manager-tls", "kyverno-policies", "signed-images", "tenant-quotas", "falco-alerts",
  ])
  expect(playable).toHaveLength(LESSONS.length)
})

describe.each(playable.map((l) => [l.id, l] as const))("%s", (_, lesson) => {
  const { events } = timeline(lesson)
  const actors = expand(lesson.actors)

  test("has a title and description that fit a search result", () => {
    expect(lesson.seo.title.length).toBeLessThanOrEqual(48)
    expect(lesson.seo.description.length).toBeGreaterThanOrEqual(lesson.lang === "zh-CN" ? 35 : 110)
    expect(lesson.seo.description.length).toBeLessThanOrEqual(160)
  })

  test("event ids are unique", () => {
    expect(new Set(events.map((e) => e.id)).size).toBe(events.length)
  })

  test("event times never go backwards", () => {
    for (let i = 1; i < events.length; i++) {
      expect(events[i].at, `${events[i].id} happens before ${events[i - 1].id}`).toBeGreaterThanOrEqual(events[i - 1].at)
    }
  })

  test("every cluster actor exists", () => {
    for (const id of actors) expect(actorById(id)?.level, id).toBe("cluster")
  })

  test("every node that joins is in the lesson, and absent until the lesson creates it", () => {
    for (const id of lesson.joining ?? []) {
      expect(actors, id).toContain(id)
      expect(lesson.pods?.[id], `${id} is there before step 1`).toBeUndefined()
      expect(podsAt(lesson, lesson.steps.length - 1)[id], `${id} is never created`).toBeDefined()
    }
  })

  test.each(lesson.steps.map((s, i) => [i + 1, s] as const))("step %i points at actors on its own level", (_, step) => {
    expect(step.events.length).toBeGreaterThan(0)
    expect(step.facts.length).toBeGreaterThan(0)
    const drawn = (id: string) => !actorById(id)?.optional || !!lesson.extras?.includes(id)
    for (const id of step.focus) {
      expect(actorById(id)?.level, `focus ${id}`).toBe(step.view)
      expect(drawn(id), `focus ${id} is optional and not in extras`).toBe(true)
      if (step.view === "cluster") expect(actors, `focus ${id}`).toContain(id)
    }
    for (const e of step.events) {
      expect(e.decoded.length, `${e.id} has nothing to decode`).toBeGreaterThan(0)
      for (const id of e.path ?? []) {
        expect(actorById(id)?.level, `${e.id} path ${id}`).toBe(step.view)
        expect(drawn(id), `${e.id} path ${id} is optional and not in extras`).toBe(true)
        if (step.view === "cluster") expect(actors, `${e.id} path ${id}`).toContain(id)
      }
    }
  })

  test("pod layouts fit on a node", () => {
    for (const layout of [lesson.pods, ...lesson.steps.map((s) => s.pods), ...events.map((e) => e.pods)]) {
      // a node that has left the cluster has no layout
      for (const slots of Object.values(layout ?? {})) expect(slots?.length ?? 0).toBeLessThanOrEqual(4)
    }
  })

  test("has a summary and timing", () => {
    expect(lesson.summary?.body).toBeTruthy()
    expect(lesson.timing?.length).toBeGreaterThan(0)
    for (const span of lesson.timing ?? []) expect(span.duration).toBeGreaterThan(0)
  })

  test("the sequence diagram has room for its lanes", () => {
    expect(lanesOf(lesson).length).toBeLessThanOrEqual(9)
  })
})

test("packets between the control plane and a card go through the API server", () => {
  const route = groundRoute("cluster", "kcm", "web-svc")
  expect(route[0]).toEqual(actorById("kcm")!.g)
  expect(route).toContainEqual(actorById("api")!.g)
  expect(route.at(-1)).toEqual(actorById("web-svc")!.g)
})

test("every group stands inside its level's floor, with its members on its plate", () => {
  for (const { level, floor, members } of GROUPS) {
    const outer = FLOORS[level]
    expect(floor.x0 > outer.x0 && floor.x1 < outer.x1 && floor.y0 > outer.y0 && floor.y1 < outer.y1).toBe(true)
    for (const id of members) {
      const [x, y] = actorById(id)!.g
      expect(x > floor.x0 && x < floor.x1 && y > floor.y0 && y < floor.y1, id).toBe(true)
    }
  }
})

describe("the Kyverno lesson", () => {
  const lesson = lessonById("kyverno-policies")!

  test("dives into the API server and comes back out of it", () => {
    const changes = lesson.steps.flatMap((step, i) => {
      const next = lesson.steps[i + 1]
      return next && next.view !== step.view ? [{ i, into: next.view === "admission" }] : []
    })
    expect(changes.some((c) => c.into) && changes.some((c) => !c.into)).toBe(true)
    for (const { i, into } of changes) {
      expect((into ? transitionAfter : surfaceAfter)(lesson, i)?.to, `after step ${i + 1}`).toBe("api")
    }
  })

  test("every card is created by an event that lands on the API server", () => {
    const { events } = timeline(lesson)
    const born = events.flatMap((e) => createdBy(lesson, e).map((id) => [id, e.path?.[1]]))
    expect(Object.fromEntries(born)).toEqual({ "kyv-vpol": "api", "kyv-report": "api", "kyv-mpol": "api", "kyv-gpol": "api", "kyv-netpol": "api" })
  })
})

describe("the node-joins lesson", () => {
  const lesson = lessonById("node-joins")!

  test("node-3 is there from the moment its instance launches until it is terminated", () => {
    const launched = lesson.steps.findIndex((s) => s.events.some((e) => e.pods?.node3))
    expect(podsAt(lesson, -1).node3).toBeUndefined()
    expect(podsAt(lesson, launched - 1).node3).toBeUndefined()
    expect(podsAt(lesson, launched).node3).toBeDefined()
    expect(podsAt(lesson, lesson.steps.length - 1).node3).toBeUndefined()
  })

  test("the cluster floor grows to take node-3 in", () => {
    const two = new Set(expand(["cp", "node1", "node2"]))
    const three = new Set([...two, "node3"])
    expect(floorFor("cluster", two)).toEqual(FLOORS.cluster)
    const [, y] = actorById("node3")!.g
    expect(floorFor("cluster", three).y0).toBeLessThan(y - 8)
  })
})

describe("the GKE lesson", () => {
  const lesson = lessonById("how-gke-works")!
  const { events, start } = timeline(lesson)
  const landed = (id: string) => events.findIndex((e) => e.id === id) + 1

  test("has no nodes until Compute Engine starts their VMs", () => {
    const vms = lesson.steps.findIndex((s) => s.events.some((e) => e.pods?.node1))
    expect(podsAt(lesson, -1)).toEqual({})
    expect(podsAt(lesson, vms, start[vms])).toEqual({})
    expect(podsAt(lesson, vms, landed("gk6"))).toEqual({ node1: [] })
    expect(podsAt(lesson, vms, landed("gk7"))).toEqual({ node1: [], node2: [] })
  })

  test("the nodes boot empty until their system Pods make them Ready", () => {
    const ready = lesson.steps.findIndex((s) => s.events.some((e) => e.id === "gk13"))
    expect(podsAt(lesson, ready, landed("gk13") - 1)).toEqual({ node1: [], node2: [] })
    expect(podsAt(lesson, ready, landed("gk13"))).toEqual({ node1: ["other", "other"], node2: ["other", "other"] })
  })
})

describe("the Vault lesson", () => {
  const lesson = lessonById("vault-agent-injector")!

  test("dives into node-2 and comes back out of it", () => {
    const changes = lesson.steps.flatMap((step, i) => {
      const next = lesson.steps[i + 1]
      return next && next.view !== step.view ? [{ i, into: next.view === "vault" }] : []
    })
    expect(changes.some((c) => c.into) && changes.some((c) => !c.into)).toBe(true)
    for (const { i, into } of changes) {
      expect((into ? transitionAfter : surfaceAfter)(lesson, i)?.to, `after step ${i + 1}`).toBe("node2")
    }
  })

  test("the init container finishes before the app reads the file, and only the app starts the Pod's work", () => {
    const { events } = timeline(lesson)
    const at = (id: string) => events.findIndex((e) => e.id === id)
    expect(at("vl18")).toBeLessThan(at("vl19"))
    const agent = events.filter((e) => e.src === "vault-agent-init")
    expect(agent.every((e) => e.at <= events[at("vl18")].at)).toBe(true)
  })

  test("every card is created by an event that lands on the API server", () => {
    const { events } = timeline(lesson)
    const born = events.flatMap((e) => createdBy(lesson, e).map((id) => [id, e.path?.[1]]))
    expect(Object.fromEntries(born)).toEqual({ "app-secret": "api" })
  })
})

describe("the Argo CD lesson", () => {
  const lesson = lessonById("argocd-gitops")!

  test("dives into node-1 and comes back out of it", () => {
    const changes = lesson.steps.flatMap((step, i) => {
      const next = lesson.steps[i + 1]
      return next && next.view !== step.view ? [{ i, into: next.view === "argocd" }] : []
    })
    expect(changes.some((c) => c.into) && changes.some((c) => !c.into)).toBe(true)
    for (const { i, into } of changes) {
      expect((into ? transitionAfter : surfaceAfter)(lesson, i)?.to, `after step ${i + 1}`).toBe("node1")
    }
  })

  test("every card is created by an event that lands on it or on an API server", () => {
    const { events } = timeline(lesson)
    const born = events.flatMap((e) => createdBy(lesson, e).map((id) => [id, e.path?.[1]]))
    expect(Object.fromEntries(born)).toEqual({ "web-app": "api", "app-cm": "ac.api", "web-svc": "ac.api", "web-deploy": "ac.api", "web-rs": "web-rs", "web-rs2": "web-rs2", "web-rs3": "web-rs3" })
  })

  test("the ReplicaSet whose rollout stalled points only at the node with the starting Pod", () => {
    const { events } = timeline(lesson)
    const stuck = events.find((e) => e.id === "ag44")!
    const edges = workloadNodes(resourcesAt(lesson, stuck.step, stuck.index + 1), podsAt(lesson, stuck.step, stuck.index + 1))
    expect(edges.filter(([a]) => a === "web-rs3")).toEqual([["web-rs3", "node1"]])
    expect(edges.filter(([a]) => a === "web-rs2")).toEqual([["web-rs2", "node1"], ["web-rs2", "node2"]])
  })
})

describe("the stuck-namespace lesson", () => {
  const lesson = lessonById("stuck-namespace")!
  const { events } = timeline(lesson)
  const at = (id: string) => events.find((e) => e.id === id)!

  test("the namespace outlives everything in it, and the PVC outlives the Pod that mounts it", () => {
    const gone = (card: string) => events.find((e) => e.res && card in e.res && e.res[card] === null)!
    expect(gone("uploads-pvc").at).toBeGreaterThan(events.filter((e) => e.pods?.node2).at(-1)!.at)
    for (const card of ["web-deploy", "web-rs", "web-svc", "uploads-pvc", "preview-db"]) {
      expect(gone(card).at, card).toBeLessThan(gone("ns-preview").at)
    }
  })

  test("the namespace's own finalizer is removed only after the last finalizer inside it", () => {
    expect(at("sn18").at).toBeLessThan(at("sn20").at)
    expect(at("sn20").info).toContain("/finalize")
  })
})

describe("the cert-manager lesson", () => {
  const lesson = lessonById("cert-manager-tls")!

  test("dives into node-1 and comes back out of it", () => {
    const changes = lesson.steps.flatMap((step, i) => {
      const next = lesson.steps[i + 1]
      return next && next.view !== step.view ? [{ i, into: next.view === "certmanager" }] : []
    })
    expect(changes.some((c) => c.into) && changes.some((c) => !c.into)).toBe(true)
    for (const { i, into } of changes) {
      expect((into ? transitionAfter : surfaceAfter)(lesson, i)?.to, `after step ${i + 1}`).toBe("node1")
    }
  })

  test("every card is created by an event that lands on an API server", () => {
    const { events } = timeline(lesson)
    const born = events.flatMap((e) => createdBy(lesson, e).map((id) => [id, e.path?.[1]]))
    expect(Object.fromEntries(born)).toEqual({ "cm-issuer": "api", "shop-ing": "api", "cm-cert": "api", "cm-cr": "api", "cm-order": "api", "cm-challenge": "api", "cm-secret": "api" })
  })

  test("Let's Encrypt is told to look only after the self-check passed, and the solver is gone before the Secret is written", () => {
    const { events } = timeline(lesson)
    const at = (id: string) => events.findIndex((e) => e.id === id)
    expect(at("cm20")).toBeLessThan(at("cm21"))
    expect(at("cm26")).toBeLessThan(at("cm31"))
    expect(podsAt(lesson, events[at("cm31")].step).node1).toHaveLength(3)
  })

  test("the self-check and the validation both come in through the load balancer and ingress-nginx", () => {
    for (const from of ["cm.ctrl", "cm.le"]) {
      const route = groundRoute("certmanager", from, "cm.solver")
      expect(route, from).toContainEqual(actorById("cm.lb")!.g)
      expect(route, from).toContainEqual(actorById("cm.nginx")!.g)
    }
    expect(groundRoute("certmanager", "cm.ctrl", "cm.le")).not.toContainEqual(actorById("cm.lb")!.g)
  })
})

describe("the signed-images lesson", () => {
  const lesson = lessonById("signed-images")!
  const { events } = timeline(lesson)

  test("dives into the API server and comes back out of it", () => {
    const changes = lesson.steps.flatMap((step, i) => {
      const next = lesson.steps[i + 1]
      return next && next.view !== step.view ? [{ i, into: next.view === "admission" }] : []
    })
    expect(changes.some((c) => c.into) && changes.some((c) => !c.into)).toBe(true)
    for (const { i, into } of changes) {
      expect((into ? transitionAfter : surfaceAfter)(lesson, i)?.to, `after step ${i + 1}`).toBe("api")
    }
  })

  test("the tag is pinned to a digest before the signature is checked, and nodes pull by digest", () => {
    const pin = events.findIndex((e) => e.id === "si13")
    const check = events.findIndex((e) => e.id === "si16")
    expect(pin).toBeGreaterThan(-1)
    expect(pin).toBeLessThan(check)
    expect(events[pin].path).toEqual(["g.kyverno", "g.mutate"])
    expect(events[check - 1].path).toEqual(["g.validate", "g.kyverno"])
    const pulls = events.filter((e) => e.src.startsWith("containerd"))
    expect(pulls.length).toBeGreaterThan(0)
    for (const e of pulls) expect(e.info).toMatch(/manifests\/sha256:/)
  })

  test("the registry is reached straight from Kyverno, not through the API server", () => {
    expect(groundRoute("admission", "g.kyverno", "g.registry")).not.toContainEqual(actorById("g.validate")!.g)
    expect(groundRoute("cluster", "node1", "registry")).not.toContainEqual(actorById("api")!.g)
    expect(groundRoute("cluster", "ci", "registry")).toEqual([[84, 34], [84, -8]])
  })

  test("every card is created by an event that lands on the API server", () => {
    const born = events.flatMap((e) => createdBy(lesson, e).map((id) => [id, e.path?.[1]]))
    expect(Object.fromEntries(born)).toEqual({ "sig-ivpol": "api", "web-rs2": "api" })
  })
})

describe("the Prometheus lesson", () => {
  const lesson = lessonById("prometheus-scrape")!
  const { events } = timeline(lesson)

  test("dives into node-1 and comes back out of it", () => {
    const changes = lesson.steps.flatMap((step, i) => {
      const next = lesson.steps[i + 1]
      return next && next.view !== step.view ? [{ i, into: next.view === "prom" }] : []
    })
    expect(changes.some((c) => c.into) && changes.some((c) => !c.into)).toBe(true)
    for (const { i, into } of changes) {
      expect((into ? transitionAfter : surfaceAfter)(lesson, i)?.to, `after step ${i + 1}`).toBe("node1")
    }
  })

  test("Prometheus scrapes Pods straight, never through the Service, and finds them through the API server", () => {
    const scrapes = events.filter((e) => e.src === "prometheus" && e.info.includes("/metrics"))
    expect(scrapes.length).toBeGreaterThan(0)
    for (const e of scrapes) expect(e.info).not.toContain("10.96.")
    expect(groundRoute("prom", "pr.prom", "pr.api")).not.toContainEqual(actorById("pr.reload")!.g)
  })

  test("every card is created by an event that lands on the API server", () => {
    const born = events.flatMap((e) => createdBy(lesson, e).map((id) => [id, e.path?.[1]]))
    expect(Object.fromEntries(born)).toEqual({ "web-sm": "api", "prom-config": "api", "web-rule": "api" })
  })
})

describe("the Helm lesson", () => {
  const lesson = lessonById("helm-install")!
  const { events } = timeline(lesson)
  const at = (id: string) => events.findIndex((e) => e.id === id)

  test("the chart is rendered on your laptop, and every write to the cluster goes through the API server", () => {
    expect(events.filter((e) => e.src === "helm").every((e) => ["api", "charts", "you"].includes(e.path![1]))).toBe(true)
    expect(events[at("hm4")].path).toEqual(["you", "you"])
  })

  test("each release record is written pending before the objects, and deployed after them", () => {
    expect(at("hm6")).toBeLessThan(at("hm7"))
    expect(at("hm9")).toBeLessThan(at("hm10"))
    expect(at("hm14")).toBeLessThan(at("hm15"))
  })
})

describe("the logs, exec and port-forward lesson", () => {
  const lesson = lessonById("logs-exec-port-forward")!

  test("dives into node-2 and comes back out of it", () => {
    const changes = lesson.steps.flatMap((step, i) => {
      const next = lesson.steps[i + 1]
      return next && next.view !== step.view ? [{ i, into: next.view === "streams" }] : []
    })
    expect(changes.some((c) => c.into) && changes.some((c) => !c.into)).toBe(true)
    for (const { i, into } of changes) {
      expect((into ? transitionAfter : surfaceAfter)(lesson, i)?.to, `after step ${i + 1}`).toBe("node2")
    }
  })

  test("the API server reaches the Pod only through the kubelet and containerd, and the kubelet reads logs without them", () => {
    const route = groundRoute("streams", "sx.api", "sx.web")
    for (const id of ["sx.kubelet", "sx.cri"]) expect(route).toContainEqual(actorById(id)!.g)
    expect(groundRoute("streams", "sx.kubelet", "sx.logs")).not.toContainEqual(actorById("sx.cri")!.g)
    expect(groundRoute("streams", "sx.web", "sx.logs")).not.toContainEqual(actorById("sx.kubelet")!.g)
  })
})

describe("the canary rollout lesson", () => {
  const lesson = lessonById("canary-rollout")!
  const { events } = timeline(lesson)
  const at = (id: string) => events.findIndex((e) => e.id === id)

  test("traffic moves to a canary only once it is ready, and away from it before its Pods go", () => {
    expect(at("ro9")).toBeLessThan(at("ro11"))
    const abort = events[at("ro27")]
    expect(abort.info.indexOf("canary-weight")).toBeLessThan(abort.info.indexOf("replicas 0"))
  })

  test("the stable Service moves only after the analysis passed and the new Pods are ready", () => {
    expect(at("ro18")).toBeLessThan(at("ro21"))
    expect(at("ro20")).toBeLessThan(at("ro21"))
    expect(resourcesAt(lesson, 5)["web-svc"]?.sub).toContain("c9f6")
  })

  test("every card is created by an event that lands on the API server", () => {
    const born = events.flatMap((e) => createdBy(lesson, e).map((id) => [id, e.path?.[1]]))
    expect(Object.fromEntries(born)).toEqual({
      "web-ro": "api", "web-canary-svc": "api", "web-at": "api", "web-rs": "api", "shop-ing-canary": "api", "web-rs2": "api", "web-ar": "api", "web-rs3": "api",
    })
  })
})

describe("the init containers and sidecars lesson", () => {
  const lesson = lessonById("init-sidecars")!
  const { events } = timeline(lesson)
  const at = (id: string) => events.findIndex((e) => e.id === id)
  const started = (actor: string) => events.findIndex((e) => e.path?.[0] === "ip.cri" && e.path?.[1] === actor)

  test("dives into node-2 after the Pod is scheduled", () => {
    const into = lesson.steps.findIndex((s) => s.view === "initpod")
    expect(into).toBeGreaterThan(0)
    expect(transitionAfter(lesson, into - 1)?.to).toBe("node2")
  })

  test("containers start in order: each init container after the last exits, the sidecar before the app", () => {
    expect(started("ip.wait")).toBeLessThan(at("is9"))
    expect(at("is9")).toBeLessThan(started("ip.migrate"))
    expect(at("is15")).toBeLessThan(started("ip.side"))
    expect(started("ip.side")).toBeLessThan(started("ip.web"))
  })

  test("on shutdown the app is stopped before its sidecar", () => {
    expect(at("is26")).toBeLessThan(at("is28"))
  })
})

describe("the LoadBalancer Service lesson", () => {
  const lesson = lessonById("loadbalancer-service")!
  const { events } = timeline(lesson)
  const at = (id: string) => events.findIndex((e) => e.id === id)

  test("the finalizer goes on before the load balancer is created, and comes off after it is deleted", () => {
    expect(at("lb5")).toBeLessThan(at("lb6"))
    expect(at("lb21")).toBeLessThan(at("lb22"))
  })

  test("the address is written back only after AWS has answered", () => {
    expect(at("lb8")).toBeLessThan(at("lb9"))
  })

  test("with Local, the health check moves before node-2 is taken out", () => {
    expect(at("lb16")).toBeLessThan(at("lb17"))
    expect(at("lb17")).toBeLessThan(at("lb18"))
  })
})
