import {OpenAI} from "RemoteServiceGateway.lspkg/HostedExternal/OpenAI"
import {AvaliableApiTypes, RemoteServiceGatewayCredentials} from "RemoteServiceGateway.lspkg/RemoteServiceGatewayCredentials"

// Test 6: one OpenAI chat completion through Remote Service Gateway.
// Credentials come from a RemoteServiceGatewayCredentials component on the same/earlier object.
@component
export class CapTestRSG extends BaseScriptComponent {
  onAwake() {
    this.createEvent("OnStartEvent").bind(() => {
      const tok = RemoteServiceGatewayCredentials.getApiToken(AvaliableApiTypes.OpenAI) || ""
      print("[CAPTEST rsg] openai token set=" + (tok.length > 20 && tok.indexOf("[INSERT") !== 0))
      const t0 = Date.now()
      OpenAI.chatCompletions({
        model: "gpt-4.1-nano",
        messages: [{role: "user", content: "Reply with exactly: SPECS hello"}],
        temperature: 0,
      })
        .then((r) => {
          const reply = r && r.choices && r.choices[0] ? r.choices[0].message.content : "(no choice)"
          print("[CAPTEST rsg] reply ms=" + (Date.now() - t0) + " text=" + reply)
        })
        .catch((e) => print("[CAPTEST rsg] ERROR ms=" + (Date.now() - t0) + " " + e))
    })
  }
}
