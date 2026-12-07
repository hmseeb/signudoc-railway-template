#!/usr/bin/env python3
"""Latest deployment status per service of a project; --logs SERVICE prints its deploy logs.

Usage: status.py <projectId> [--logs ServiceName] [--wait]
"""
import pathlib
import sys
import time

sys.path.insert(0, str(pathlib.Path("~/.claude/skills/create-template-for-railway/scripts").expanduser()))
import rw  # noqa: E402

pid = sys.argv[1]
Q = """query($p:String!){project(id:$p){services{edges{node{id name
       deployments(first:1){edges{node{id status createdAt}}}}}}}}"""


def snapshot():
    out = {}
    for e in rw.gql(Q, {"p": pid})["project"]["services"]["edges"]:
        n = e["node"]
        d = n["deployments"]["edges"]
        out[n["name"]] = d[0]["node"] if d else None
    return out


if "--wait" in sys.argv:
    for _ in range(80):
        s = snapshot()
        states = {k: (v or {}).get("status") for k, v in s.items()}
        print(time.strftime("%H:%M:%S"), states, flush=True)
        if all(v in ("SUCCESS", "FAILED", "CRASHED", "REMOVED") for v in states.values()):
            break
        time.sleep(15)
else:
    s = snapshot()
    for k, v in s.items():
        print(k, v)

if "--logs" in sys.argv:
    name = sys.argv[sys.argv.index("--logs") + 1]
    dep = snapshot()[name]["id"]
    logs = rw.gql("query($d:String!){deploymentLogs(deploymentId:$d,limit:400){message severity}}", {"d": dep})["deploymentLogs"]
    for line in logs:
        print(line["message"])
