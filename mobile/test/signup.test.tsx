import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import Signup from '../src/app/signup';

const mockReplace = jest.fn();
jest.mock('expo-router', () => ({ router: { replace: (...a: unknown[]) => mockReplace(...a), push: jest.fn() } }));

function respond(status: number, body: unknown) {
  (global.fetch as jest.Mock).mockResolvedValueOnce({ ok: status < 300, status, json: async () => body });
}

beforeEach(() => {
  global.fetch = jest.fn();
  mockReplace.mockReset();
});

async function fill() {
  await fireEvent.changeText(screen.getByTestId('signup-fullName'), 'Ana Diaz');
  await fireEvent.changeText(screen.getByTestId('signup-email'), 'ana@example.com');
  await fireEvent.changeText(screen.getByTestId('signup-phone'), '310 555 0100');
  await fireEvent.changeText(screen.getByTestId('signup-vehicleMake'), 'Kia');
  await fireEvent.changeText(screen.getByTestId('signup-vehicleModel'), 'Niro');
  await fireEvent.changeText(screen.getByTestId('signup-vehicleYear'), '2022');
}

describe('Signup screen', () => {
  it('sends the application and goes to the status screen', async () => {
    await render(<Signup />);
    await fill();
    await fireEvent.press(screen.getByRole('radio', { name: 'Austin' }));
    respond(201, { id: 'd1', status: 'applied' });
    await fireEvent.press(screen.getByTestId('signup-submit'));
    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/status'));
    const [url, init] = (global.fetch as jest.Mock).mock.calls[0];
    expect(url).toBe('http://localhost:4317/v1/drivers');
    expect(JSON.parse(init.body)).toMatchObject({ fullName: 'Ana Diaz', market: 'Austin', vehicleYear: 2022 });
  });

  it('shows the server field errors under each field', async () => {
    await render(<Signup />);
    await fill();
    respond(422, { title: 'Some fields need fixing', errors: { vehicleYear: ['Vehicles from 2014 or newer'] } });
    await fireEvent.press(screen.getByTestId('signup-submit'));
    expect(await screen.findByText('Vehicles from 2014 or newer')).toBeTruthy();
    expect(screen.getByTestId('signup-error')).toHaveTextContent('Some fields need fixing');
    expect(mockReplace).not.toHaveBeenCalled();
  });

  it('says so plainly when the phone is offline', async () => {
    await render(<Signup />);
    await fill();
    (global.fetch as jest.Mock).mockRejectedValueOnce(new TypeError('Network request failed'));
    await fireEvent.press(screen.getByTestId('signup-submit'));
    expect(await screen.findByText("Can't reach Mile Proof. Check your connection.")).toBeTruthy();
  });
});
