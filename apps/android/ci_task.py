"""Cloud-test helper: create a phone task with the runner's GitHub OIDC token, then wait for its outcome."""

import json
import os
import sys
import time
import urllib.request

API = "https://sazhgaisyhkdbrooycdv.supabase.co/functions/v1/ocade-app/"


def call(route, body, token):
    request = urllib.request.Request(API + route, data=json.dumps(body).encode(), method="POST",
                                     headers={"Content-Type": "application/json", "Authorization": "Bearer " + token})
    with urllib.request.urlopen(request, timeout=60) as response:
        return json.loads(response.read())


def oidc():
    url = os.environ["ACTIONS_ID_TOKEN_REQUEST_URL"] + "&audience=ocade-app"
    request = urllib.request.Request(url, headers={"Authorization": "Bearer " + os.environ["ACTIONS_ID_TOKEN_REQUEST_TOKEN"]})
    with urllib.request.urlopen(request, timeout=30) as response:
        return json.loads(response.read())["value"]


if sys.argv[1] == "create":
    print(json.dumps(call("ci", {"goal": sys.argv[2], "name": "Android emulator", "platform": "android"}, oidc())))
else:
    token, task_id, deadline = sys.argv[2], sys.argv[3], time.monotonic() + 600
    while time.monotonic() < deadline:
        poll = call("status", {"task_id": task_id}, token)
        print(poll, flush=True)
        if poll["status"] in ("done", "failed", "cancelled"):
            print(json.dumps(poll))
            sys.exit(0 if poll["status"] == "done" else 1)
        time.sleep(10)
    sys.exit("timed out waiting for the phone task")
