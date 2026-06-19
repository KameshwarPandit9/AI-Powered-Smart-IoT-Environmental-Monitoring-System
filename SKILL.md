# Add New Sensor Type

## Description
This skill guides you through adding a new sensor type to the Smart-IoT-System frontend dashboard. It involves updating the sensor library configuration to include the new sensor's properties for proper visualization.

## Prerequisites
- Basic understanding of JavaScript objects
- Access to the frontend/app.js file
- Knowledge of the sensor's measurement unit and typical range

## Steps

1. **Define Sensor Properties**
   - Choose a unique `id` (lowercase, no spaces, e.g., 'new_sensor')
   - Define `name` (display name, e.g., 'New Sensor')
   - Specify `unit` (measurement unit, e.g., 'units')
   - Select `type` ('gauge' for circular display or 'line' for chart)
   - Set `min` and `max` values for the sensor range
   - Choose a `color` (hex code for visualization)

2. **Update SENSOR_LIBRARY Array**
   - Open `frontend/app.js`
   - Locate the `SENSOR_LIBRARY` array
   - Add a new object with the defined properties
   - Example:
     ```javascript
     { id: 'new_sensor', name: 'New Sensor', unit: 'units', type: 'gauge', min: 0, max: 100, color: '#ff0000' }
     ```

3. **Optional: Update DEFAULT_SENSORS**
   - If this sensor should be shown by default, add its `id` to the `DEFAULT_SENSORS` array
   - Example: `const DEFAULT_SENSORS = ['temperature', 'humidity', 'gas', 'new_sensor'];`

4. **Test the Dashboard**
   - Start the server (`npm start` in backend)
   - Open the frontend in browser
   - Verify the new sensor appears in the dashboard
   - Check that data visualization works correctly

## Quality Checks
- Sensor appears in the dashboard interface
- Correct unit and range are displayed
- Color matches the intended design
- No JavaScript errors in console

## Related Skills
- Backend Device Route Extension (for adding new device types)
- Data Upload Testing (for verifying sensor data flow)