from banc import ModbusRTU, ModbusError, RelayD, AoB

bus = ModbusRTU('/dev/cu.usbmodem5C682229601')
try:
    print('Relay:', RelayD(bus, 1).version())
    print('AO:   ', AoB(bus, 2).version())
except ModbusError as e:
    print('Erreur:', e)
finally:
    bus.close()
