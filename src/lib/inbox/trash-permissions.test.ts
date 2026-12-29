import { describe, it, expect } from "vitest"
import { canChangeEmailTrash, emailListAccess } from "./trash-permissions"

const mail = {kind:"email",accountId:"assigned"}
describe("mail Trash authorization", () => {
  it("allows reversible Trash for assigned writable mail without permanent deletion permission", () => {
    expect(canChangeEmailTrash(mail,"reply",false,true)).toBe(true)
    expect(canChangeEmailTrash(mail,"manage",false,true)).toBe(true)
  })
  it("rejects read-only, unassigned, revoked, accountless and chat rows", () => {
    expect(canChangeEmailTrash(mail,"read",false,true)).toBe(false)
    expect(canChangeEmailTrash({...mail,accountId:null},"reply",false,true)).toBe(false)
    expect(canChangeEmailTrash({...mail,kind:"chat"},"reply",true,true)).toBe(false)
    expect(canChangeEmailTrash(mail,"reply",false,false)).toBe(false)
    expect(canChangeEmailTrash(mail,emailListAccess(mail,[],true),false,true)).toBe(false)
  })
  it("preserves owner/admin access and never interprets read-only as write", () => {
    expect(canChangeEmailTrash(mail,"reply",true,false)).toBe(true)
    expect(canChangeEmailTrash(mail,"read",true,true)).toBe(false)
    expect(emailListAccess(mail,[{id:"assigned",level:"read"}],true)).toBe("read")
    expect(emailListAccess(mail,[{id:"assigned",level:"reply"}],true)).toBe("reply")
  })
})
